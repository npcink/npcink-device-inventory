<?php
if (!defined('ABSPATH')) {
	exit;
}

class Npcink_Device_Inventory_Assistant_Auth
{
	public const OPTION = Npcink_Device_Inventory_V3_Tables::ASSISTANT_TOKENS_OPTION;

	private static function all()
	{
		global $wpdb;
		$tokens = get_option(self::OPTION, array());
		if (!is_array($tokens) || !empty($wpdb->last_error)) {
			return null;
		}
		foreach ($tokens as $token) {
			if (!is_array($token) || !isset($token['id'], $token['name'], $token['created_at'], $token['enabled'], $token['hash']) || !is_string($token['hash'])) {
				return null;
			}
		}
		return array_values($tokens);
	}

	// Serialize the entire read/modify/write, not just the final update: a concurrent
	// create must never save a stale snapshot containing a revoked credential.
	private static function change($callback)
	{
		global $wpdb;
		$lock = 'ndi_ai_' . md5($wpdb->options);
		// phpcs:disable WordPress.DB.DirectDatabaseQuery.DirectQuery,WordPress.DB.DirectDatabaseQuery.NoCaching -- Connection-scoped lock, never cached.
		if (intval($wpdb->get_var($wpdb->prepare('SELECT GET_LOCK(%s, 1)', $lock))) !== 1) {
			return null;
		}
		try {
			wp_cache_delete(self::OPTION, 'options');
			wp_cache_delete('notoptions', 'options');
			$tokens = self::all();
			if ($tokens === null) {
				return null;
			}
			$before = $tokens;
			$result = $callback($tokens);
			if ($tokens !== $before && !update_option(self::OPTION, $tokens, false)) {
				return null;
			}
			return $result;
		} finally {
			$wpdb->get_var($wpdb->prepare('SELECT RELEASE_LOCK(%s)', $lock));
		}
		// phpcs:enable WordPress.DB.DirectDatabaseQuery.DirectQuery,WordPress.DB.DirectDatabaseQuery.NoCaching
	}

	public static function create($name = 'Local AI')
	{
		return self::change(static function (&$tokens) use ($name) {
			$raw = 'ndi_ai_' . bin2hex(random_bytes(24));
			$hash = hash('sha256', $raw);
			$id = substr($hash, 0, 12);
			$name = sanitize_text_field($name);
			$tokens[] = array('id' => $id, 'name' => $name, 'hash' => $hash, 'enabled' => true, 'created_at' => current_time('mysql'));
			return array('token' => $raw, 'id' => $id, 'name' => $name);
		});
	}

	public static function public_all()
	{
		$tokens = self::all();
		return $tokens === null ? null : array_map(static function ($token) {
			return array('id' => $token['id'], 'name' => $token['name'], 'enabled' => !empty($token['enabled']), 'createdAt' => $token['created_at']);
		}, $tokens);
	}

	public static function revoke($id)
	{
		return self::change(static function (&$tokens) use ($id) {
			foreach ($tokens as $index => $token) {
				if ($token['id'] === $id) {
					$tokens[$index]['enabled'] = false;
					return true;
				}
			}
			return false;
		});
	}

	public static function authenticate($request)
	{
		$header = $request->get_header('authorization');
		if (!is_string($header) || !preg_match('/^Bearer\s+(ndi_ai_[a-f0-9]{48})$/D', $header, $matches)) {
			return false;
		}
		$hash = hash('sha256', $matches[1]);
		foreach (self::all() ?? array() as $token) {
			if (!empty($token['enabled']) && hash_equals($token['hash'], $hash)) {
				return true;
			}
		}
		return false;
	}
}
