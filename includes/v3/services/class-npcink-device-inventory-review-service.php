<?php

if (!defined('ABSPATH')) {
	exit;
}

// phpcs:disable WordPress.DB.DirectDatabaseQuery.DirectQuery,WordPress.DB.DirectDatabaseQuery.NoCaching -- Approval requires fresh state, row locks and atomic writes.
class Npcink_Device_Inventory_Review_Service
{
	/** Only an unclaimed, single legacy candidate with independent component matches may be staged. */
	public static function stage($input, $candidate, $incoming)
	{
		$c = $candidate['comparison'];
		foreach (array('legacyMacOverlap', 'boardModel', 'cpuModel', 'memorySerial', 'diskSerial') as $signal) {
			if (($c[$signal] ?? '') !== 'same') {
				return null;
			}
		}
		if (in_array('different', $c, true) || !array_intersect(array_column($incoming, 'type'), array('system_uuid_v2', 'pci_permanent_mac_v2'))) {
			return null;
		}
		$id = $candidate['assetId'];
		$target = self::target($id, $incoming, $input, false);
		if (!$target) {
			return null;
		}
		// No uploaded owner, note, extra source payload or HTTP data in the temporary copy.
		$input['raw'] = array('_npcink_device' => array('schema_version' => 5, 'observation_id' => $input['observation_uuid']));
		return array('input' => $input, 'state' => $target['state'], 'candidate' => $candidate);
	}

	private static function target($id, $incoming, $input, $lock)
	{
		global $wpdb;
		$asset = $lock ? (new Npcink_Device_Inventory_Asset_Repository())->find_by_id_for_update($id)
			: $wpdb->get_row($wpdb->prepare('SELECT * FROM %i WHERE id = %d', Npcink_Device_Inventory_V3_Tables::assets(), $id), ARRAY_A);
		if (!$asset || $asset['status'] !== 'active' || $asset['asset_type'] !== 'computer' || !$asset['latest_observation_id']
			|| $asset['asset_number'] === '' || $input['observed_at'] <= $asset['latest_observed_at']) {
			return null;
		}
		$claims = (new Npcink_Device_Inventory_Identity_Repository())->audit_claims(array($id => $incoming));
		if ($claims === null) {
			return null;
		}
		$values = array_column($incoming, 'value');
		foreach ($claims as $claim) {
			// A direct match, a new owner, or existing strong registration needs a fresh upload, not reassignment.
			if (intval($claim['asset_id']) !== $id || in_array($claim['identity_value'], $values, true)
				|| in_array($claim['identity_type'], Npcink_Device_Inventory_Identity_Repository::ALLOWED_TYPES, true)) {
				return null;
			}
		}
		return array('state' => hash('sha256', wp_json_encode(array($asset, $claims))), 'number' => $asset['asset_number']);
	}

	private static function inspect($reference, $lock)
	{
		global $wpdb;
		// A legacy nontransactional table would leave partial claims after a failed approval.
		$transactional = $wpdb->get_var($wpdb->prepare(
			"SELECT COUNT(*) FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = DATABASE() AND ENGINE = 'InnoDB' AND TABLE_NAME IN (%s, %s, %s, %s, %s)",
			Npcink_Device_Inventory_V3_Tables::assets(), Npcink_Device_Inventory_V3_Tables::observations(),
			Npcink_Device_Inventory_V3_Tables::identities(), Npcink_Device_Inventory_V3_Tables::events(),
			Npcink_Device_Inventory_V3_Tables::name(Npcink_Device_Inventory_V3_Tables::REVIEWS)
		));
		if (intval($transactional) !== 5) {
			return null;
		}
		$pending = (new Npcink_Device_Inventory_Review_Repository())->pending($reference, $lock);
		if (!$pending) {
			return null;
		}
		$input = $pending['input'];
		$id = $pending['candidate']['assetId'];
		$calculator = new Npcink_Device_Inventory_Device_Identity_Service();
		$incoming = $calculator->identities(array('asset' => array('hardware' => $input['hardware'])));
		$target = self::target($id, $incoming, $input, $lock);
		if (!$incoming || !$target || !hash_equals($pending['state'], $target['state'])) {
			return null;
		}
		$matches = $calculator->candidates(new Npcink_Device_Inventory_Asset_Repository(), array($input['hardware']));
		$receipt = (new Npcink_Device_Inventory_Observation_Repository())->find_by_upload_id($input['observation_uuid']);
		if ($matches !== array(array($pending['candidate'])) || $receipt) {
			return null;
		}
		return $pending + array('number' => $target['number'], 'incoming' => $incoming);
	}

	private static function nonce_action($reference, $pending)
	{
		return 'ndi-review:' . get_current_blog_id() . ':' . $reference . ':' . $pending['state'] . ':' . $pending['input']['payload_hash'];
	}

	private static function apply($reference, $number, $nonce)
	{
		global $wpdb;
		if (!current_user_can('manage_options') || $wpdb->query('START TRANSACTION') === false) {
			return false;
		}
		$committed = false;
		$identities = new Npcink_Device_Inventory_Identity_Repository();
		$observations = new Npcink_Device_Inventory_Observation_Repository();
		$events = new Npcink_Device_Inventory_Event_Service(new Npcink_Device_Inventory_Event_Repository());
		try {
			$pending = self::inspect($reference, true);
			if (!$pending || $number !== $pending['number'] || !wp_verify_nonce($nonce, self::nonce_action($reference, $pending))) {
				return false;
			}
			$id = $pending['candidate']['assetId'];
			foreach ($pending['incoming'] as $index => $identity) {
				$claim = $identities->claim($id, $identity, $index === 0);
				if ($claim['status'] !== Npcink_Device_Inventory_Identity_Repository::CLAIM_INSERTED) {
					return false;
				}
			}
			$observation = $observations->create($id, $pending['input']);
			if (!$observation || !(new Npcink_Device_Inventory_Review_Repository())->resolve($reference)) {
				return false;
			}
			$audit = array('reviewId' => $reference, 'observation_id' => intval($observation['id']),
				'mode' => 'reviewed', 'identityTypes' => array_column($pending['incoming'], 'type'), 'comparison' => $pending['candidate']['comparison']);
			if (!$events->record($id, 'admin', 'observation_received', '管理员确认历史设备并关联采集：' . $reference, $audit)) {
				return false;
			}
			$committed = $wpdb->query('COMMIT') !== false;
			return $committed;
		} finally {
			if (!$committed) {
				$wpdb->query('ROLLBACK');
			}
			(new Npcink_Device_Inventory_Asset_Repository())->invalidate_cache();
			$identities->invalidate_cache();
			$observations->invalidate_cache();
			$events->invalidate_cache();
		}
	}

	/** Authenticated admin-post only. The CLI can provide the GET URL, never the confirmation nonce. */
	public static function handle()
	{
		nocache_headers();
		send_frame_options_header();
		if (!headers_sent()) {
			header('Referrer-Policy: no-referrer');
		}
		if (!current_user_can('manage_options') || !wp_get_session_token()) {
			wp_die('请使用本站管理员账号登录。', '', array('response' => 403));
		}
		$reference = isset($_GET['review']) && is_string($_GET['review']) ? sanitize_text_field(wp_unslash($_GET['review'])) : '';
		if (!preg_match('/^REV-[A-F0-9]{12}$/D', $reference)) {
			wp_die('复核编号无效。', '', array('response' => 400));
		}
		$method = isset($_SERVER['REQUEST_METHOD']) ? sanitize_text_field(wp_unslash($_SERVER['REQUEST_METHOD'])) : '';
		if ($method === 'POST') {
			$nonce = isset($_POST['_wpnonce']) && is_string($_POST['_wpnonce']) ? sanitize_text_field(wp_unslash($_POST['_wpnonce'])) : '';
			$pending = (new Npcink_Device_Inventory_Review_Repository())->pending($reference, false);
			if (!$pending || !wp_verify_nonce($nonce, self::nonce_action($reference, $pending))) {
				wp_die('确认已失效，请重新核对复核状态。', '', array('response' => 403));
			}
			$number = isset($_POST['number']) && is_string($_POST['number']) ? sanitize_text_field(wp_unslash($_POST['number'])) : '';
			if ($number === '' || !self::apply($reference, $number, $nonce)) {
				wp_die('未能确认关联结果。请先核对复核状态、资产编号及最新观测，不要重复提交。', '', array('response' => 409));
			}
			wp_die('关联成功，已记录管理员操作。无需再次上传。', '设备复核', array('response' => 200));
		}
		$pending = $method === 'GET' ? self::inspect($reference, false) : null;
		if (!$pending) {
			wp_die('当前无法关联。记录可能已处理、过期，或设备证据已变化。请重新核对。', '', array('response' => 409));
		}
		$html = '<h1>确认历史设备</h1><p>复核编号：' . esc_html($reference) . '<br>在用资产：<strong>' . esc_html($pending['number'])
			. '</strong>（ID ' . intval($pending['candidate']['assetId']) . '）<br>采集时间：' . esc_html($pending['input']['observed_at']) . ' UTC</p>'
			. '<p>主板型号和 CPU 型号一致，旧网卡地址、内存和硬盘序列均有重合。请先核对实物，不能仅凭配置确认。</p>'
			. '<p>确认后将登记本次硬件身份、更新最新采集并记录操作人。不会新建或合并资产，也不会修改责任人。</p>'
			. '<form method="post" action="' . esc_url(admin_url('admin-post.php?action=ndi_review&review=' . $reference)) . '">'
			. wp_nonce_field(self::nonce_action($reference, $pending), '_wpnonce', false, false)
			. '<label>输入资产编号确认：<input name="number" required autocomplete="off"></label> <button class="button" type="submit">确认关联</button></form>';
		// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- Fixed markup with individually escaped fields above.
		wp_die($html, '设备复核', array('response' => 200));
	}
}
