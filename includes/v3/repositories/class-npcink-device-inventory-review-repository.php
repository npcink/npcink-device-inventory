<?php

if (!defined('ABSPATH')) {
	exit;
}

// phpcs:disable WordPress.DB.DirectDatabaseQuery.DirectQuery,WordPress.DB.DirectDatabaseQuery.NoCaching -- Short-lived site-specific diagnostics; expiry and deduplication require fresh reads.
class Npcink_Device_Inventory_Review_Repository
{
	const TTL = 604800;
	const CAPACITY = 500;
	const WINDOW = 900;
	const INPUT_TTL = 86400;

	private static function table()
	{
		return Npcink_Device_Inventory_V3_Tables::name(Npcink_Device_Inventory_V3_Tables::REVIEWS);
	}

	public static function cleanup()
	{
		global $wpdb;
		if ($wpdb->query($wpdb->prepare('UPDATE %i SET sealed_input = NULL WHERE created_at <= %d AND sealed_input IS NOT NULL', self::table(), time() - self::INPUT_TTL)) === false) {
			return false;
		}
		return $wpdb->query($wpdb->prepare('DELETE FROM %i WHERE created_at <= %d', self::table(), time() - self::TTL));
	}

	public function record($identities, $reason, $version, $candidates, $pending = null)
	{
		global $wpdb;
		$version = is_string($version) && preg_match('/^\d{1,4}\.\d{1,4}\.\d{1,4}$/D', $version) ? $version : null;
		$evidence = wp_json_encode(array('reason' => $reason, 'collectorVersion' => $version, 'candidates' => $candidates));
		$values = array_column($identities, 'value');
		sort($values, SORT_STRING);
		$table = self::table();
		$key = hash_hmac('sha256', $table . ':' . implode(':', $values) . ':' . $evidence . ':' . ($pending['state'] ?? ''), wp_salt('auth'));
		// Serialize lookup, capacity check and insert across upload workers on this site only.
		$lock = 'ndi:' . substr(hash('sha256', $table), 0, 48);
		$previous = $wpdb->suppress_errors();
		try {
			if (intval($wpdb->get_var($wpdb->prepare('SELECT GET_LOCK(%s, 1)', $lock))) !== 1) {
				return null;
			}
			try {
				return $this->store($table, $key, $evidence, $pending);
			} finally {
				$wpdb->get_var($wpdb->prepare('SELECT RELEASE_LOCK(%s)', $lock));
			}
		} finally {
			$wpdb->suppress_errors($previous);
		}
	}

	private function store($table, $key, $evidence, $pending)
	{
		global $wpdb;
		$now = time();
		if (self::cleanup() === false) {
			return null;
		}
		$existing = $wpdb->get_var($wpdb->prepare('SELECT reference FROM %i WHERE dedupe = %s AND resolved_at IS NULL AND created_at > %d LIMIT 1', $table, $key, $now - self::WINDOW));
		if ($wpdb->last_error) {
			return null;
		}
		if ($existing) {
			$updated = $wpdb->query($wpdb->prepare('UPDATE %i SET attempts = attempts + 1, last_seen = %d WHERE reference = %s AND resolved_at IS NULL', $table, $now, $existing));
			return $updated === 1 ? $existing : null;
		}
		$count = $wpdb->get_var($wpdb->prepare('SELECT COUNT(*) FROM %i', $table));
		if ($count === null || intval($count) >= self::CAPACITY) {
			return null;
		}
		$reference = 'REV-' . strtoupper(bin2hex(random_bytes(6)));
		$sealed = $pending ? self::seal($reference, $now, $pending) : null;
		$ok = $wpdb->insert($table, array('sealed_input' => $sealed, 'reference' => $reference, 'created_at' => $now, 'last_seen' => $now, 'dedupe' => $key, 'evidence' => $evidence));
		return $ok ? $reference : null;
	}

	// No database-only key fallback. A configuration key rotation invalidates pending inputs.
	private static function key($reference, $created)
	{
		$secret = defined('AUTH_KEY') ? constant('AUTH_KEY') : '';
		if (!is_string($secret) || strlen($secret) < 32 || $secret === 'put your unique phrase here'
			|| !function_exists('sodium_crypto_secretbox') || !function_exists('sodium_crypto_secretbox_open')) {
			return null;
		}
		return hash_hmac('sha256', 'ndi-review-v1:' . self::table() . ':' . $reference . ':' . $created, $secret, true);
	}

	private static function seal($reference, $created, $pending)
	{
		$key = self::key($reference, $created);
		$json = wp_json_encode($pending);
		if (!$key || !$json || strlen($json) > 524288) {
			return null;
		}
		$nonce = random_bytes(24);
		return base64_encode($nonce . sodium_crypto_secretbox($json, $nonce, $key));
	}

	public function pending($reference, $lock)
	{
		global $wpdb;
		$table = self::table();
		$row = $lock
			? $wpdb->get_row($wpdb->prepare('SELECT created_at, sealed_input FROM %i WHERE reference = %s AND resolved_at IS NULL FOR UPDATE', $table, $reference), ARRAY_A)
			: $wpdb->get_row($wpdb->prepare('SELECT created_at, sealed_input FROM %i WHERE reference = %s AND resolved_at IS NULL', $table, $reference), ARRAY_A);
		if (empty($row['sealed_input']) || intval($row['created_at']) <= time() - self::INPUT_TTL) {
			return null;
		}
		$key = self::key($reference, $row['created_at']);
		$bytes = base64_decode($row['sealed_input'], true);
		if (!$key || !$bytes || strlen($bytes) <= 40) {
			return null;
		}
		$json = sodium_crypto_secretbox_open(substr($bytes, 24), substr($bytes, 0, 24), $key);
		return $json ? json_decode($json, true) : null;
	}

	public function resolve($reference)
	{
		global $wpdb;
		return $wpdb->query($wpdb->prepare(
			'UPDATE %i SET sealed_input = NULL, resolved_at = %d WHERE reference = %s AND resolved_at IS NULL AND sealed_input IS NOT NULL AND created_at > %d',
			self::table(), time(), $reference, time() - self::INPUT_TTL
		)) === 1;
	}

	public function read($reference, $since, $before, $limit)
	{
		global $wpdb;
		$rows = $wpdb->get_results($wpdb->prepare(
			'SELECT id, reference, created_at, last_seen, attempts, evidence, resolved_at, (sealed_input IS NOT NULL) AS staged FROM %i
			 WHERE created_at > %d AND last_seen >= %d AND id < %d AND ((%s = \'\' AND resolved_at IS NULL) OR reference = %s)
			 ORDER BY id DESC LIMIT %d',
			self::table(), time() - self::TTL, $since, $before, $reference, $reference, $limit + 1
		), ARRAY_A);
		if ($wpdb->last_error || !is_array($rows)) {
			return null;
		}
		$items = array();
		foreach (array_slice($rows, 0, $limit) as $row) {
			$data = json_decode($row['evidence'], true);
			if (!is_array($data) || !isset($data['reason'], $data['candidates'])) {
				throw new UnexpectedValueException();
			}
			$item = array(
				'resolvedAt' => $row['resolved_at'] ? gmdate('c', $row['resolved_at']) : null,
				'reviewId' => $row['reference'], 'reason' => $data['reason'], 'collectorVersion' => $data['collectorVersion'] ?? null,
				'createdAt' => gmdate('c', $row['created_at']), 'lastSeen' => gmdate('c', $row['last_seen']),
				'expiresAt' => gmdate('c', intval($row['created_at']) + self::TTL), 'attempts' => intval($row['attempts']),
				'candidateAssetIds' => array_column($data['candidates'], 'assetId'),
			);
			if ($reference !== '') {
				$item['candidates'] = $data['candidates'];
				$until = intval($row['created_at']) + self::INPUT_TTL;
				if ($row['staged'] && $until > time() && !$row['resolved_at']) {
					$item['preflightUrl'] = admin_url('admin-post.php?action=ndi_review&review=' . rawurlencode($reference));
					$item['preflightExpiresAt'] = gmdate('c', $until);
				}
			}
			$items[] = $item;
		}
		if ($reference !== '' && !$items) {
			throw new InvalidArgumentException('Review not found or expired.');
		}
		return array('view' => 'identity', 'scope' => 'identityReviews', 'items' => $items, 'pagination' => array('nextBefore' => count($rows) > $limit ? intval($rows[$limit - 1]['id']) : null));
	}
}
