<?php
/** Run only via scripts/check-docker.sh against its disposable WordPress database. */
if (!defined('WP_CLI') || !WP_CLI || wp_get_environment_type() !== 'local' || get_option('blogname') !== 'Npcink Device Inventory Docker Check') {
	throw new RuntimeException('Integration tests require the isolated Docker test site.');
}

function npcink_integration_assert($condition, $message) {
	if (!$condition) {
		throw new RuntimeException(esc_html($message));
	}
}

$assets = new Npcink_Device_Inventory_Asset_Repository();
$observations = new Npcink_Device_Inventory_Observation_Repository();
$identities = new Npcink_Device_Inventory_Identity_Repository();
$events = new Npcink_Device_Inventory_Event_Repository();
$ingest = new Npcink_Device_Inventory_Observation_Ingest_Service($assets, $identities, $observations, new Npcink_Device_Inventory_Event_Service($events), new Npcink_Device_Inventory_Device_Identity_Service(), new Npcink_Device_Inventory_Review_Repository());
$asset_ids = array();
$make_asset = static function ($type, $status) use ($assets, &$asset_ids) {
	$asset = $assets->create(array(
		'asset_type' => $type, 'asset_number' => 'INTEGRATION-' . wp_generate_uuid4(), 'name' => 'Integration fixture',
		'owner_name' => '', 'department' => '未分配', 'status' => $status, 'category' => '',
		'purchase_price' => 0, 'residual_value' => 0, 'financial_residual_value' => 0, 'metadata' => array(),
	));
	npcink_integration_assert(is_array($asset), 'Asset fixture creation failed.');
	$asset_ids[] = intval($asset['id']);
	return $asset;
};
$observe = static function ($asset, $date, $label) use ($observations) {
	$row = $observations->create($asset['id'], array('source' => 'integration', 'schema_version' => 1, 'observed_at' => $date,
		'summary' => array('hostname' => $label), 'hardware' => array('cpu' => array('brand' => $label)), 'raw' => array('private' => 'must-not-leak')));
	npcink_integration_assert(is_array($row), 'Observation fixture creation failed.');
	return intval($row['id']);
};

try {
	$first = $make_asset('computer', 'active');
	$second = $make_asset('computer', 'inactive');
	$archived = $make_asset('computer', 'deleted');
	$custom = $make_asset('custom', 'active');
	$observe($first, '2026-01-01 00:00:00', 'old');
	$middle_id = $observe($first, '2026-01-02 00:00:00', 'middle');
	$new_id = $observe($first, '2026-01-02 00:00:00', 'new');
	$second_id = $observe($second, '2026-01-02 00:00:00', 'second');
	$observe($archived, '2026-01-02 00:00:00', 'archived');
	$observe($custom, '2026-01-02 00:00:00', 'custom');
	wp_set_current_user(get_user_by('login', 'npcink-e2e-admin')->ID);
	// Fail the second import event after both asset writes, using the real database transaction.
	global $wpdb;
	$assets_table = Npcink_Device_Inventory_V3_Tables::assets();
	$events_table = Npcink_Device_Inventory_V3_Tables::events();
	$before_import = array(
		(int) $wpdb->get_var($wpdb->prepare('SELECT COUNT(*) FROM %i', $assets_table)),
		(int) $wpdb->get_var($wpdb->prepare('SELECT COUNT(*) FROM %i', $events_table)),
	);
	$event_inserts = 0;
	$fail_second_import_event = static function ($query) use ($events_table, &$event_inserts) {
		if (strpos($query, 'INSERT INTO `' . $events_table . '`') === 0 && ++$event_inserts === 2) {
			return 'INSERT INTO npcink_deliberately_missing_table (id) VALUES (1)';
		}
		return $query;
	};
	$import_request = new WP_REST_Request('POST', '/npcink-device-inventory/v1/assets/import');
	$import_request->set_header('Content-Type', 'application/json');
	$import_request->set_body(wp_json_encode(array('items' => array(
		array('operation' => 'create', 'input' => array('assetNumber' => 'IMPORT-' . wp_generate_uuid4(), 'name' => 'Rollback first row')),
		array('operation' => 'create', 'input' => array('assetNumber' => 'IMPORT-' . wp_generate_uuid4(), 'name' => 'Rollback second row')),
	))));
	add_filter('query', $fail_second_import_event);
	$previous_suppression = $wpdb->suppress_errors(true);
	try {
		$failed_import = rest_do_request($import_request);
	} finally {
		remove_filter('query', $fail_second_import_event);
		$wpdb->suppress_errors($previous_suppression);
	}
	npcink_integration_assert($event_inserts === 2 && $failed_import->get_status() === 500 && $failed_import->get_data()['code'] === 'event_create_failed', 'Second-row import database failure was not returned.');
	npcink_integration_assert($before_import === array(
		(int) $wpdb->get_var($wpdb->prepare('SELECT COUNT(*) FROM %i', $assets_table)),
		(int) $wpdb->get_var($wpdb->prepare('SELECT COUNT(*) FROM %i', $events_table)),
	), 'A failed CSV batch left earlier asset or event writes behind.');
	echo "Real import transaction rollback after a second-row failure passed.\n";
	$removed_route = rest_do_request(new WP_REST_Request('GET', '/npcink-device-inventory/v1/observations'));
	npcink_integration_assert($removed_route->get_status() === 404 && $removed_route->get_data()['code'] === 'rest_no_route', 'Unused global observation route must be absent.');
	$history = rest_do_request(new WP_REST_Request('GET', '/npcink-device-inventory/v1/assets/' . $first['uuid'] . '/observations'));
	npcink_integration_assert($history->get_status() === 200 && count($history->get_data()['data']) === 3, 'Per-asset observation history must remain intact.');
	npcink_integration_assert(rest_do_request(new WP_REST_Request('GET', '/npcink-device-inventory/v1/analysis/collection-trends'))->get_status() === 200, 'Collection trends must remain available.');
	$legacy_options = Npcink_Device_Inventory_V3_Tables::options();
	$legacy_options['count_available_assets_only'] = true;
	$legacy_options['depreciation_period_months'] = 30;
	$legacy_options['unrelated_extension'] = 'preserved';
	update_option(Npcink_Device_Inventory_V3_Tables::OPTION, $legacy_options);
	$settings_request = new WP_REST_Request('PATCH', '/npcink-device-inventory/v1/settings');
	$settings_request->set_header('content-type', 'application/json');
	$settings_request->set_body(wp_json_encode(array('countAvailableAssetsOnly' => false, 'depreciationPeriodMonths' => 48, 'observationRetentionDays' => 90)));
	$settings_response = rest_do_request($settings_request);
	npcink_integration_assert($settings_response->get_status() === 200 && !array_key_exists('countAvailableAssetsOnly', $settings_response->get_data()['data']), 'Settings must ignore the retired key and omit it from responses.');
	$saved_options = get_option(Npcink_Device_Inventory_V3_Tables::OPTION);
	npcink_integration_assert($saved_options['observation_retention_days'] === 90 && $saved_options['depreciation_period_months'] === 30 && !isset($settings_response->get_data()['data']['depreciationPeriodMonths']) && $saved_options['unrelated_extension'] === 'preserved' && $saved_options['count_available_assets_only'] === true, 'Settings update must preserve unrelated stored data and ignore the retired key.');
	echo "Real removed-route, asset history and legacy settings compatibility passed.\n";
	$request_page = static function ($params) {
		$request = new WP_REST_Request('GET', '/npcink-device-inventory/v1/analysis/hardware-observations');
		$request->set_query_params($params);
		return rest_do_request($request);
	};
	$page = $request_page(array('afterAssetId' => $first['id'] - 1, 'pageSize' => 1));
	npcink_integration_assert($page->get_status() === 200, 'Admin analysis request failed.');
	$data = $page->get_data();
	npcink_integration_assert(array_column($data['data'], 'id') === array($new_id, $middle_id), 'Newest-two ordering/timestamp tie failed.');
	npcink_integration_assert(!array_key_exists('raw', $data['data'][0]) && !array_key_exists('raw_json', $data['data'][0]), 'Raw payload leaked.');
	npcink_integration_assert($data['pagination']['nextAfterAssetId'] === intval($first['id']), 'Cursor did not advance by asset.');
	$next = $request_page(array('afterAssetId' => $data['pagination']['nextAfterAssetId'], 'throughAssetId' => $data['pagination']['throughAssetId'], 'pageSize' => 25))->get_data();
	npcink_integration_assert(array_column($next['data'], 'id') === array($second_id) && $next['pagination']['nextAfterAssetId'] === null, 'Cursor/exclusion of archived and custom assets failed.');
	npcink_integration_assert($request_page(array('pageSize' => 26))->get_status() === 400, 'Invalid page size was accepted.');
	$projected = $request_page(array('changesOnly' => true, 'afterAssetId' => $first['id'] - 1, 'throughAssetId' => $second['id']))->get_data()['data'];
	npcink_integration_assert($projected[0]['changes'] === array(array('field' => 'cpu', 'before' => 'middle', 'after' => 'new')), 'Unexpected hardware change or timestamp tie order.');
	npcink_integration_assert(count($projected[1]['observations']) === 1 && !$projected[1]['compared'], 'One snapshot must not imply a comparison.');
	npcink_integration_assert(strpos(wp_json_encode($projected), 'must-not-leak') === false && !isset($projected[0]['hardware']), 'Projection must not include source records.');
	$scan = $assets->inventory_page($first['id'] - 1, (int) $custom['id'], 1, 'collection');
	npcink_integration_assert($scan['pagination']['nextAfterAssetId'] === (int) $first['id'] && !array_key_exists('hardware_json', $scan['items'][0]), 'CLI light scan must be bounded and omit hardware.');
	$detail = $assets->inventory_page($scan['pagination']['nextAfterAssetId'], $scan['pagination']['throughAssetId'], 25, 'asset');
	npcink_integration_assert(count($detail['items']) === 1 && (int) $detail['items'][0]['id'] === (int) $second['id'], 'CLI scan leaked custom or archived computers.');
	$facts = Npcink_Device_Inventory_Facts::computer($detail['items'][0], new DateTimeImmutable('2026-02-02T00:00:00Z'), 'asset');
	npcink_integration_assert($facts['attention'] && $facts['ageDays'] === 31 && !in_array('责任人', $facts['missing'], true) && $facts['hardware']['cpu'] === 'second', 'CLI inventory facts differ from ledger.');
	$inventory_cli = static function ($command) {
		$output = WP_CLI::runcommand('npcink inventory ' . $command, array('launch' => false, 'return' => 'stdout'));
		$payload = json_decode($output, true);
		npcink_integration_assert(isset($payload['items']) && strpos($output, 'must-not-leak') === false, 'Invalid or unsafe CLI response.');
		return $payload['items'];
	};
	$cli_asset = $inventory_cli('asset ' . $second['id'])[0];
	npcink_integration_assert($cli_asset['hardware']['cpu'] === 'second' && !isset($cli_asset['ownerName']), 'CLI asset projection failed.');
	npcink_integration_assert($inventory_cli('changes ' . $first['id']) === array($projected[0]), 'CLI and Web comparison must match.');
	$bounds = ' --after=' . $first['id'] . ' --through=' . $custom['id'];
	$light = $inventory_cli('collection' . $bounds);
	npcink_integration_assert(count($light) === 1 && !isset($light[0]['hardware']) && $light[0]['assetId'] === (int) $second['id'], 'CLI collection scope changed.');
	$quality = $inventory_cli('quality' . $bounds);
	$hardware = $inventory_cli('hardware' . $bounds);
	$registration = $inventory_cli('identity ' . $second['id'])[0];
	npcink_integration_assert($registration['registered'] === array() && $registration['observed'] === array(), 'CPU alone must not establish identity.');
	$values = $inventory_cli('value' . $bounds);
	npcink_integration_assert(array_column($values, 'assetType') === array('computer', 'custom') && $values[1]['configuredResidualMode'] === null, 'Value must include custom assets but exclude archived computers.');
	$asset_request = new WP_REST_Request('GET', '/npcink-device-inventory/v1/assets');
	$asset_request->set_query_params(array('search' => $second['asset_number'], 'includeHardware' => true));
	$web_asset = rest_do_request($asset_request)->get_data()['data'][0];
	npcink_integration_assert(count($hardware) === 1 && $hardware[0]['hardware'] === $web_asset['inventoryHardware'] && !$hardware[0]['ownerAssigned'], 'CLI/Web hardware mismatch.');
	npcink_integration_assert($quality[0]['missing'] === $web_asset['missingFields'] && $web_asset['missingFields'] === $cli_asset['missing'], 'CLI/Web quality mismatch.');
	echo "Real bounded inventory projection, missing fields and changes passed.\n";
	$lookup_import = static function ($numbers) {
		$request = new WP_REST_Request('POST', '/npcink-device-inventory/v1/assets/import/lookup');
		$request->set_header('content-type', 'application/json');
		$request->set_body(wp_json_encode(array('assetNumbers' => $numbers)));
		return rest_do_request($request);
	};
	$lookup = $lookup_import(array(strtolower($first['asset_number']), $archived['asset_number'], 'INTEGRATION-', 'MISSING-123'));
	npcink_integration_assert($lookup->get_status() === 200, 'Import lookup failed for the administrator.');
	$matches = array_column($lookup->get_data()['data'], null, 'uuid');
	npcink_integration_assert(count($matches) === 2 && isset($matches[$first['uuid']], $matches[$archived['uuid']]), 'Import lookup must match case-insensitively without returning substring matches.');
	npcink_integration_assert($matches[$archived['uuid']]['status'] === 'deleted' && !isset($matches[$first['uuid']]['latestObservation']['hardware']), 'Import lookup must preserve deleted numbers and omit complete hardware.');
	npcink_integration_assert($lookup_import(array_fill(0, 101, 'A1'))->get_status() === 400, 'Import lookup accepted more than 100 numbers.');
	npcink_integration_assert($lookup_import(array(array('A1')))->get_status() === 400, 'Import lookup accepted a nested value.');
	wp_set_current_user(0);
	npcink_integration_assert($request_page(array())->get_status() === 403, 'Anonymous analysis access was accepted.');
	npcink_integration_assert($lookup_import(array('A1'))->get_status() === 403, 'Anonymous import lookup was accepted.');
	$subscriber = wp_create_user('npcink-integration-subscriber', wp_generate_password(), 'subscriber@example.invalid');
	wp_set_current_user($subscriber);
	npcink_integration_assert($request_page(array())->get_status() === 403, 'Subscriber analysis access was accepted.');
	npcink_integration_assert($lookup_import(array('A1'))->get_status() === 403, 'Subscriber import lookup was accepted.');
	wp_set_current_user(0);
	require_once ABSPATH . 'wp-admin/includes/user.php';
	wp_delete_user($subscriber);

	// Exercise token scope through real REST permissions, not just the auth service.
	$scope_options = Npcink_Device_Inventory_V3_Tables::options();
	$scope_options['client_tokens'][] = array('id' => 'scope-agent', 'secret' => 'scope-test-secret', 'enabled' => true);
	update_option(Npcink_Device_Inventory_V3_Tables::OPTION, $scope_options);
	$signed_request = static function ($method, $route, $body = '{}') {
		$timestamp = (string) time();
		$nonce = wp_generate_uuid4();
		$payload = "npcink-device-upload-v2\n" . $method . "\n" . rtrim($route, '/') . "\nscope-agent\n" . $timestamp . "\n" . $nonce . "\n" . hash('sha256', $body);
		$request = new WP_REST_Request($method, $route);
		$request->set_body($body);
		$request->set_header('content-type', 'application/json');
		$request->set_header('x-npcink-device-signature-version', '2');
		$request->set_header('x-npcink-device-token-id', 'scope-agent');
		$request->set_header('x-npcink-device-timestamp', $timestamp);
		$request->set_header('x-npcink-device-nonce', $nonce);
		$request->set_header('x-npcink-device-signature', 'sha256=' . hash_hmac('sha256', $payload, 'scope-test-secret'));
		return $request;
	};
	$verify_route = '/npcink-device-inventory/v1/device-observations/verify';
	$verify_request = $signed_request('GET', $verify_route);
	npcink_integration_assert(rest_do_request($verify_request)->get_status() === 200, 'Signed v2 connection verification failed.');
	npcink_integration_assert(rest_do_request($verify_request)->get_status() === 401, 'Signed verify nonce replay was accepted.');
	foreach (array('/npcink-device-inventory/v1/assets', '/npcink-device-inventory/v1/settings', '/npcink-device-inventory/v1/backup', '/npcink-device-inventory/v1/analysis/hardware-observations') as $management_route) {
		npcink_integration_assert(rest_do_request($signed_request('GET', $management_route))->get_status() === 403, 'Device token gained management/read access: ' . $management_route);
	}
	$query_verify = $signed_request('GET', $verify_route);
	$query_verify->set_query_params(array('rest_route' => $verify_route));
	npcink_integration_assert(rest_do_request($query_verify)->get_status() === 200, 'Query-form WordPress route was rejected.');
	$unsigned_verify = $signed_request('GET', $verify_route);
	$unsigned_verify->set_query_params(array('extra' => '1'));
	npcink_integration_assert(rest_do_request($unsigned_verify)->get_status() === 400, 'Unsigned query parameters were accepted.');
	echo "Real signed v2 verification, replay and token scope passed.\n";
	$migrated_tokens = Npcink_Device_Inventory_V3_Tables::client_tokens();
	$autoload_options = get_option(Npcink_Device_Inventory_V3_Tables::OPTION, array());
	npcink_integration_assert(!isset($autoload_options['client_tokens']), 'Migrated client tokens remained in the autoloaded options blob.');
	npcink_integration_assert(isset($migrated_tokens[0]['secret']) && $migrated_tokens[0]['secret'] === 'scope-test-secret', 'Migrated client token secret was lost.');
	$alloptions = wp_load_alloptions();
	npcink_integration_assert(!isset($alloptions[Npcink_Device_Inventory_V3_Tables::CLIENT_TOKENS_OPTION]), 'Client token option was still autoloaded after migration.');
	npcink_integration_assert(strpos(wp_json_encode($alloptions), 'scope-test-secret') === false, 'Client token secret was present in autoloaded options.');

	$hardware = json_decode(file_get_contents('/workspace/tests/fixtures/device-observation-demo.json'), true);
	$nested_inventory = array('futureHardwareFact' => false, 'zeroValue' => 0, 'description' => '<USB> & literal\n  A  B', 'C:\\hardware path' => 'value');
	for ($level = 0; $level < 16; $level++) {
		$nested_inventory = array('children' => $nested_inventory);
	}
	$hardware['platformData'] = $nested_inventory;
	$hardware['volumes'] = array(array('mount' => 'C:\\', 'fsType' => 'NTFS', 'size' => 500000000000));
	$hardware['storage'] = array(
		'topology' => array('status' => 'partial', 'volumeMappings' => array(
			array('mount' => 'C:', 'diskDevices' => array('disk-a', 'disk-b'), 'partitionDevices' => array('part-a', 'part-b'), 'matchStatus' => 'matched'),
			array('mount' => 'D:', 'diskDevices' => array(), 'matchStatus' => 'ambiguous', 'reason' => 'duplicate_identifier'),
		)),
		'health' => array(array('StorageUniqueId' => 'uid-b', 'Temperature' => 32)),
		'healthMappings' => array(array('healthRecordIndex' => 0, 'storageUniqueId' => 'uid-b', 'storageSerialNumber' => 'serial-b', 'matchStatus' => 'matched')),
	);
	$hardware['graphics']['controllers'][0]['dxgiMatchStatus'] = 'ambiguous';
	$hardware['graphics']['controllers'][0]['dxgiMatchReason'] = 'ambiguous_instance_match';
	$hardware['collection'] = array('hardwareProbes' => array(array('source' => 'storage_health', 'status' => 'failed', 'error' => 'query_failed')));
	$payload = array('observation' => array(
		'_npcink_device' => array('schema_version' => 5, 'observation_id' => wp_generate_uuid4(), 'collector' => array('name' => 'integration', 'collected_at' => gmdate('c'))),
		'asset' => array('hardware' => $hardware, 'summary' => array('hostname' => 'integration-upload')),
	));
	$accepted = $ingest->ingest($payload);
	npcink_integration_assert(!is_wp_error($accepted), 'Real ingest fixture failed: ' . (is_wp_error($accepted) ? $accepted->get_error_message() : ''));
	$stored_inventory = $observations->find_by_id($accepted['data']['observation']['id']);
	$stored_hardware = json_decode($stored_inventory['hardware_json'], true);
	foreach (array('platformData', 'volumes', 'collection', 'storage', 'graphics') as $category) {
		npcink_integration_assert($stored_hardware[$category] === $hardware[$category], 'Complete hardware field was lost in real database storage: ' . $category);
	}
	$identity = (new Npcink_Device_Inventory_Device_Identity_Service())->identities($payload['observation'])[0];
	$upload_id = $identities->find_asset_id_by_identity($identity['type'], $identity['value']);
	$asset_ids[] = intval($upload_id);
	global $wpdb;
	$count = static function ($table) use ($wpdb, $upload_id) { return (int) $wpdb->get_var($wpdb->prepare('SELECT COUNT(*) FROM %i WHERE asset_id = %d', $table, $upload_id)); };
	$before_observations = $count(Npcink_Device_Inventory_V3_Tables::observations());
	$before_events = $count(Npcink_Device_Inventory_V3_Tables::events());
	$retried = $ingest->ingest($payload);
	npcink_integration_assert(!is_wp_error($retried) && $retried['data']['mode'] === 'duplicate' && $retried['data']['observation']['id'] === $accepted['data']['observation']['id'], 'Retry did not return the original receipt.');
	npcink_integration_assert($count(Npcink_Device_Inventory_V3_Tables::observations()) === $before_observations && $count(Npcink_Device_Inventory_V3_Tables::events()) === $before_events, 'Retry duplicated observation or event.');
	$changed = $payload;
	$changed['observation']['asset']['summary']['hostname'] = 'changed';
	$conflict = $ingest->ingest($changed);
	npcink_integration_assert(is_wp_error($conflict) && $conflict->get_error_code() === 'observation_id_conflict', 'Changed facts reused a receipt.');
	$stored_raw = json_decode($stored_inventory['raw_json'], true);
	npcink_integration_assert(!isset($stored_raw['asset']['hardware']) && !isset($stored_raw['hardware']), 'Hardware duplicated in raw storage.');
	npcink_integration_assert(strlen(wp_json_encode($accepted)) < 2048 && !isset($accepted['data']['observation']['hardware']), 'Upload receipt echoed full inventory.');
	$payload['observation']['_npcink_device']['observation_id'] = wp_generate_uuid4();
	// Inject a real database error only into the latest-pointer UPDATE, after the observation INSERT.
	$fail_update = static function ($query) use ($wpdb) {
		return strpos($query, 'SET updated_at = updated_at, latest_observation_id =') !== false ? 'UPDATE npcink_deliberately_missing_table SET id = 1' : $query;
	};
	add_filter('query', $fail_update);
	$previous_suppression = $wpdb->suppress_errors(true);
	try { $failed = $ingest->ingest($payload); }
	finally { remove_filter('query', $fail_update); $wpdb->suppress_errors($previous_suppression); }
	npcink_integration_assert(is_wp_error($failed) && $failed->get_error_code() === 'observation_create_failed', 'Failed latest-pointer update was acknowledged.');
	npcink_integration_assert($count(Npcink_Device_Inventory_V3_Tables::observations()) === $before_observations && $count(Npcink_Device_Inventory_V3_Tables::events()) === $before_events, 'MariaDB rollback left observation/event writes behind.');

	// A row read inside the transaction must disappear from ID caches after rollback.
	$wpdb->query('START TRANSACTION');
	$rolled_back_id = $observe($assets->find_by_id($upload_id), gmdate('Y-m-d H:i:s'), 'rolled-back');
	$wpdb->query('ROLLBACK');
	$assets->invalidate_cache();
	$observations->invalidate_cache();
	npcink_integration_assert($observations->find_by_id($rolled_back_id) === null, 'Rolled-back observation survived in the ID cache.');

	// Failure to promote the primary identity must abort every ingest write.
	$fail_primary = static function ($query) {
		return strpos($query, 'SET is_primary = CASE') !== false ? 'UPDATE npcink_deliberately_missing_table SET id = 1' : $query;
	};
	add_filter('query', $fail_primary);
	$previous_suppression = $wpdb->suppress_errors(true);
	try { $failed_primary = $ingest->ingest($payload); }
	finally { remove_filter('query', $fail_primary); $wpdb->suppress_errors($previous_suppression); }
	npcink_integration_assert(is_wp_error($failed_primary) && $failed_primary->get_error_code() === 'identity_claim_failed', 'Failed primary update was acknowledged.');
	npcink_integration_assert($count(Npcink_Device_Inventory_V3_Tables::observations()) === $before_observations && $count(Npcink_Device_Inventory_V3_Tables::events()) === $before_events, 'Failed primary update left observation/event writes behind.');

	// Another connection can cache the previous committed state after pre-commit invalidation.
	// Simulate that reader just before COMMIT using the same object-cache namespace.
	$read_before_commit = static function ($query) use ($assets, $observations, $events, $upload_id) {
		if (trim($query) === 'COMMIT') {
			$transaction_db = $GLOBALS['wpdb'];
			$pending_latest = $transaction_db->get_var($transaction_db->prepare('SELECT latest_observation_id FROM %i WHERE id = %d', Npcink_Device_Inventory_V3_Tables::assets(), $upload_id));
			$reader_db = new wpdb(DB_USER, DB_PASSWORD, DB_NAME, DB_HOST);
			$reader_db->set_prefix($transaction_db->prefix);
			$GLOBALS['wpdb'] = $reader_db;
			try {
				$cached_asset = $assets->find_by_id($upload_id);
				npcink_integration_assert(is_array($cached_asset) && !$reader_db->last_error, 'Independent reader must read the actual plugin tables.');
				npcink_integration_assert(intval($cached_asset['latest_observation_id']) !== intval($pending_latest), 'Independent reader must cache the previous committed snapshot.');
				$observations->list_for_asset($upload_id, 1, 100);
				$events->list_for_asset($upload_id, 1, 100);
			} finally {
				$GLOBALS['wpdb'] = $transaction_db;
				$reader_db->close();
			}
		}
		return $query;
	};
	add_filter('query', $read_before_commit);
	try { $committed = $ingest->ingest($payload); }
	finally { remove_filter('query', $read_before_commit); }
	npcink_integration_assert(!is_wp_error($committed), 'Cache-race ingest did not commit.');
	npcink_integration_assert(intval($assets->find_by_id($upload_id)['latest_observation_id']) === $committed['data']['observation']['id'], 'Committed latest pointer hidden by pre-commit reader cache.');
	npcink_integration_assert($observations->list_for_asset($upload_id, 1, 100)['total'] === $before_observations + 1, 'Committed observation list remained stale.');
	npcink_integration_assert($events->list_for_asset($upload_id, 1, 100)['total'] === $before_events + 1, 'Committed event list remained stale.');
	$before_observations++;
	$before_events++;

	// Restoring receipt IDs and DECIMAL columns must preserve the original facts.
	$database_amounts = array('purchase_price' => '9999999999.99', 'residual_value' => '0.00', 'financial_residual_value' => '1234.56');
	$api_amounts = array('purchasePrice' => 9999999999.99, 'secondHandMarketValue' => 0.0, 'financialResidualValue' => 1234.56);
	npcink_integration_assert($wpdb->update(Npcink_Device_Inventory_V3_Tables::assets(), $database_amounts, array('id' => $upload_id)) === 1, 'Could not set the backup money fixture.');
	$receipt_controller = new Npcink_Device_Inventory_Backup_Restore_Controller();
	$receipt_export_request = new WP_REST_Request('GET', '/');
	$receipt_export_request->set_param('sections', 'assets,observations');
	$receipt_export = $receipt_controller->export_backup($receipt_export_request)->get_data()['data']['backup'];
	$receipt_backup = array('schema' => $receipt_export['schema'],
		'assets' => array_values(array_filter($receipt_export['assets'], static function ($row) use ($upload_id) { return intval($row['id']) === intval($upload_id); })),
		'observations' => array_values(array_filter($receipt_export['observations'], static function ($row) use ($upload_id) { return intval($row['assetId']) === intval($upload_id); })));
	npcink_integration_assert(count($receipt_backup['assets']) === 1, 'Backup omitted the money fixture.');
	foreach ($api_amounts as $field => $expected) {
		npcink_integration_assert($receipt_backup['assets'][0][$field] === $expected, 'Backup changed amount: ' . $field);
	}
	npcink_integration_assert(count($receipt_backup['observations']) === $before_observations && !empty($receipt_backup['observations'][0]['observationId']), 'Export lost receipt metadata.');
	$exported_original = array_values(array_filter($receipt_backup['observations'], static function ($row) use ($payload) { return $row['observationId'] === $payload['observation']['_npcink_device']['observation_id']; }));
	npcink_integration_assert(count($exported_original) === 1 && $exported_original[0]['hardware']['storage'] === $hardware['storage'], 'Backup export lost storage relationships.');
	$wpdb->delete(Npcink_Device_Inventory_V3_Tables::observations(), array('asset_id' => $upload_id));
	npcink_integration_assert($wpdb->update(Npcink_Device_Inventory_V3_Tables::assets(), array_fill_keys(array_keys($database_amounts), '1.00'), array('id' => $upload_id)) === 1, 'Could not replace fixture amounts before import.');
	$observations->invalidate_cache();
	$restore_receipts_request = new WP_REST_Request('POST', '/');
	$restore_receipts_request->set_header('content-type', 'application/json');
	$restore_receipts_request->set_body(wp_json_encode(array('backup' => $receipt_backup, 'dryRun' => false)));
	$restored_receipts = $receipt_controller->restore_backup($restore_receipts_request);
	npcink_integration_assert(!is_wp_error($restored_receipts), 'Receipt restore failed.');
	$actual_amounts = $wpdb->get_row($wpdb->prepare('SELECT purchase_price, residual_value, financial_residual_value FROM %i WHERE id = %d', Npcink_Device_Inventory_V3_Tables::assets(), $upload_id), ARRAY_A);
	npcink_integration_assert($actual_amounts === $database_amounts, 'Backup JSON round trip changed persisted DECIMAL amounts.');
	npcink_integration_assert($count(Npcink_Device_Inventory_V3_Tables::observations()) === $before_observations, 'Restore merged collections that shared a timestamp.');
	$restored_retry = $ingest->ingest($payload);
	npcink_integration_assert(!is_wp_error($restored_retry) && $restored_retry['data']['mode'] === 'duplicate', 'Restore lost retry idempotency.');
	npcink_integration_assert($count(Npcink_Device_Inventory_V3_Tables::observations()) === $before_observations && $count(Npcink_Device_Inventory_V3_Tables::events()) === $before_events, 'Restored receipt retry duplicated data.');
	$restored_inventory = $observations->find_by_id($restored_retry['data']['observation']['id']);
	$restored_hardware = json_decode($restored_inventory['hardware_json'], true);
	npcink_integration_assert($restored_hardware['storage'] === $hardware['storage'] && $restored_hardware['graphics'] === $hardware['graphics'], 'Backup restore lost component relations or graphics diagnostics.');
	echo "Real receipt export/restore, DECIMAL amount round trip and retry idempotency passed.\n";

	// Failed wpdb reads can look exactly like empty result sets. Never export or
	// restore successfully when a section read or a duplicate lookup fails.
	$backup_controller = new Npcink_Device_Inventory_Backup_Restore_Controller();
	$export_request = new WP_REST_Request('GET', '/');
	$export_request->set_param('sections', 'assets');
	$valid_export = $backup_controller->export_backup($export_request)->get_data()['data']['backup'];
	$restore_backup = array('schema' => $valid_export['schema'], 'assets' => array($valid_export['assets'][0]));
	$restore_backup['assets'][0]['name'] = 'Must roll back after a later lookup fails';
	$restore_backup['observations'] = array(array('assetNumber' => $restore_backup['assets'][0]['assetNumber'], 'observedAt' => '2026-01-01 00:00:00'));
	$original_name = $valid_export['assets'][0]['name'];
	foreach (array('export', 'preview', 'import') as $failure_stage) {
		$started = false;
		$injected = false;
		$fail_backup_read = static function ($query) use ($failure_stage, &$started, &$injected) {
			if (trim($query) === 'START TRANSACTION') { $started = true; }
			$matches = $failure_stage === 'export' ? strpos($query, 'SELECT id, uuid, asset_type') === 0
				: ($failure_stage === 'preview' ? strpos($query, 'WHERE uuid =') !== false
				: $started && strpos($query, 'AND schema_version =') !== false);
			if ($matches) {
				$injected = true;
				return 'SELECT * FROM npcink_deliberately_missing_backup_table';
			}
			return $query;
		};
		$previous_suppress = $wpdb->suppress_errors(true);
		add_filter('query', $fail_backup_read);
		try {
			if ($failure_stage === 'export') {
				$failed_backup = $backup_controller->export_backup($export_request);
			} else {
				$restore_request = new WP_REST_Request('POST', '/');
				$restore_request->set_header('content-type', 'application/json');
				$restore_request->set_body(wp_json_encode(array('backup' => $restore_backup, 'dryRun' => $failure_stage === 'preview')));
				$failed_backup = $backup_controller->restore_backup($restore_request);
			}
		} finally {
			remove_filter('query', $fail_backup_read);
			$wpdb->suppress_errors($previous_suppress);
		}
		npcink_integration_assert($injected, 'Backup SQL failure injection did not run: ' . $failure_stage);
		npcink_integration_assert(is_wp_error($failed_backup) && $failed_backup->get_error_code() === ($failure_stage === 'export' ? 'backup_export_failed' : 'backup_restore_failed'), 'Backup SQL failure was reported as success: ' . $failure_stage);
		$name = $wpdb->get_var($wpdb->prepare('SELECT name FROM %i WHERE id = %d', Npcink_Device_Inventory_V3_Tables::assets(), $restore_backup['assets'][0]['id']));
		npcink_integration_assert($name === $original_name, 'Failed restore did not roll back an earlier asset update.');
	}
	echo "Real backup export, preview and import read-failure rollback passed.\n";

	// Commit an archive on an independent connection immediately before ingest starts its transaction.
	// The first asset lookup is already cached as active; the locking read must bypass that cache.
	$assets->find_by_id($upload_id);
	$archive_on_begin = static function ($query) use ($wpdb, $upload_id) {
		if (trim($query) === 'START TRANSACTION') {
			$other = new wpdb(DB_USER, DB_PASSWORD, DB_NAME, DB_HOST);
			$other->update(Npcink_Device_Inventory_V3_Tables::assets(), array('status' => 'deleted'), array('id' => $upload_id));
			$other->close();
		}
		return $query;
	};
	add_filter('query', $archive_on_begin);
	try { $rejected = $ingest->ingest($payload); }
	finally { remove_filter('query', $archive_on_begin); }
	npcink_integration_assert(is_wp_error($rejected) && $rejected->get_error_code() === 'asset_archived', 'Concurrent archive was bypassed.');
	npcink_integration_assert($count(Npcink_Device_Inventory_V3_Tables::observations()) === $before_observations, 'Archive race inserted an observation.');
	$payload['observation']['_npcink_device']['collector']['collected_at'] = '2099-01-01T00:00:00Z';
	$future = $ingest->ingest($payload);
	npcink_integration_assert(is_wp_error($future) && $future->get_error_code() === 'invalid_observation_time', 'Future timestamp accepted.');
	echo "Real REST permissions, latest-two cursor SQL, rollback, archive race and clock validation passed.\n";
	// Cross-version fallback must survive real SQL reads, locks and the unique claim index.
	$sample = array('baseboard' => array('manufacturer' => 'Example', 'product' => 'Alpha', 'serial' => 'must-not-leak'),
		'cpu' => array('brand' => 'QA CPU'), 'network' => array('identityInterfaces' => array(array('pnpDeviceId' => 'PCI\\TEST', 'permanentAddress' => '00:12:34:56:78:90'))));
	$send = static function ($hardware, $version) use ($ingest) {
		$collector = array('name' => 'integration', 'version' => $version, 'collected_at' => gmdate('c'));
		$hardware['collection']['collector'] = $collector;
		return $ingest->ingest(array('observation' => array(
			'_npcink_device' => array('schema_version' => 5, 'observation_id' => wp_generate_uuid4(), 'collector' => $collector),
			'asset' => array('hardware' => $hardware, 'summary' => array('device_model' => 'QA')),
		)));
	};
	$original = $send($sample, '0.4.4');
	npcink_integration_assert(!is_wp_error($original) && $original['data']['mode'] === 'created', 'Initial hardware registration failed.');
	$original_id = (int) $original['data']['asset']['id'];
	$asset_ids[] = $original_id;
	$sample['baseboard']['manufacturer'] = 'Example Inc.';
	$sample['hardwareUuid'] = wp_generate_uuid4();
	$again = $send($sample, '0.4.7');
	npcink_integration_assert(!is_wp_error($again) && $again['data']['mode'] === 'matched' && (int) $again['data']['asset']['id'] === $original_id, 'Vendor drift duplicated the asset.');
	$sample['hardwareUuid'] = wp_generate_uuid4();
	$blocked = $send($sample, '0.4.7');
	npcink_integration_assert(is_wp_error($blocked) && $blocked->get_error_code() === 'identity_evidence_conflict' && $observations->list_for_asset($original_id, 1, 2)['total'] === 2, 'Shared board overrode UUID or wrote a third observation.');
	wp_set_current_user(get_user_by('login', 'npcink-e2e-admin')->ID);
	$review_id = $blocked->get_error_data()['details']['details']['reviewId'] ?? '';
	npcink_integration_assert(preg_match('/^REV-[A-F0-9]{12}$/D', $review_id), 'Conflict was not recorded after rollback.');
	$retry = $send($sample, '0.4.7');
	npcink_integration_assert(is_wp_error($retry) && $retry->get_error_data()['details']['details'] === array('reviewId' => $review_id), 'Duplicate upload created a new reference or exposed evidence.');
	$recent = $inventory_cli('identity --reviews --since=1h --limit=1')[0];
	npcink_integration_assert($recent['reviewId'] === $review_id && $recent['attempts'] === 2 && !isset($recent['candidates']), 'Review list did not deduplicate or project.');
	$detail = $inventory_cli('identity --review=' . $review_id)[0];
	npcink_integration_assert($detail['candidateAssetIds'] === array($original_id) && $detail['candidates'][0]['comparison']['systemUuid'] === 'different' && strpos(json_encode($detail), $sample['hardwareUuid']) === false, 'Invalid or unsafe review evidence.');
	$review_table = Npcink_Device_Inventory_V3_Tables::name(Npcink_Device_Inventory_V3_Tables::REVIEWS);
	$wpdb->update($review_table, array('created_at' => time() - 604801), array('reference' => $review_id));
	npcink_integration_assert(!in_array($review_id, array_column($inventory_cli('identity --reviews'), 'reviewId'), true), 'Expired record visible before cleanup.');
	npcink_integration_assert(Npcink_Device_Inventory_Review_Repository::cleanup() === 1, 'Review cleanup failed.');
	$history = $inventory_cli('identity ' . $original_id . ' --history')[0]['comparison'];
	npcink_integration_assert($history['collectorVersions'] === array('0.4.7', '0.4.4') && $history['signals']['boardSerial'] === 'same', 'Cross-version CLI history failed.');
	$pair = $inventory_cli('identity ' . $original_id . ' --compare=' . $second['id'])[0]['comparison'];
	npcink_integration_assert($pair['signals']['boardSerial'] === 'unknown', 'Missing board cannot confirm a match.');
	$simulated = $inventory_cli('identity ' . $original_id . ' --simulate')[0];
	npcink_integration_assert($simulated['fallbackEvidence'] === 'none' && !$simulated['hasLegacyClaims'], 'Candidate search must exclude self.');
	echo "Real cross-version reconciliation, conflict rollback and CLI diagnostics passed.\n";
	// Exercise the admin-post flow on a synthetic legacy asset. No asset ID or hardware is accepted from POST.
	$legacy = $make_asset('computer', 'active');
	$legacy_id = intval($legacy['id']);
	$parts = array('baseboard' => array('manufacturer' => 'Review', 'product' => 'Review Model'), 'cpu' => array('brand' => 'Review CPU'),
		'memory' => array(array('serial' => 'must-not-leak-ram')), 'disks' => array(array('serial' => 'must-not-leak-disk')));
	$old = $parts + array('network' => array(array('mac' => '00:12:34:56:ab:cd')));
	$new = $parts + array('network' => array('identityInterfaces' => array(array('pnpDeviceId' => 'PCI\\QA', 'permanentAddress' => '00:12:34:56:ab:cd'))));
	$observations->create($legacy_id, array('source' => 'integration', 'schema_version' => 1, 'observed_at' => '2026-01-01 00:00:00', 'summary' => array(), 'hardware' => $old, 'raw' => array()));
	$blocked = $send($new, '0.4.7');
	$ref = $blocked->get_error_data()['details']['details']['reviewId'];
	$detail = $inventory_cli('identity --review=' . $ref)[0];
	$review_repo = new Npcink_Device_Inventory_Review_Repository();
	$stored = $wpdb->get_row($wpdb->prepare('SELECT * FROM %i WHERE reference = %s', $review_table, $ref), ARRAY_A);
	npcink_integration_assert(strpos(json_encode($stored), 'must-not-leak') === false, 'Raw review leaked to storage.');
	if (defined('AUTH_KEY') && strlen(AUTH_KEY) >= 32 && function_exists('sodium_crypto_secretbox')) {
		npcink_integration_assert(isset($detail['preflightUrl']) && $stored['sealed_input'], 'Missing protected approval.');
		$wpdb->update($review_table, array('sealed_input' => 'AAAA' . substr($stored['sealed_input'], 4) . 'AAAA'), array('reference' => $ref));
		npcink_integration_assert(!$review_repo->pending($ref, false), 'Modified ciphertext opened.');
		$wpdb->update($review_table, array('sealed_input' => $stored['sealed_input']), array('reference' => $ref));
		$wpdb->update($review_table, array('created_at' => time() - 86401), array('reference' => $ref));
		$review_repo::cleanup();
		$stale = $wpdb->get_row($wpdb->prepare('SELECT * FROM %i WHERE reference = %s', $review_table, $ref), ARRAY_A);
		npcink_integration_assert($stale && $stale['sealed_input'] === null && !isset($inventory_cli('identity --review=' . $ref)[0]['preflightUrl']), 'Expired input not cleared independently.');
		$wpdb->update($review_table, array('created_at' => $stored['created_at'], 'sealed_input' => $stored['sealed_input']), array('reference' => $ref));
		$die = static function () { return static function ($message, $title, $args) { throw new RuntimeException($message, $args['response']); }; };
		$attempt = static function ($status, $post = array()) use ($ref) {
			$_GET = array('review' => $ref);
			$_SERVER['REQUEST_METHOD'] = $post ? 'POST' : 'GET';
			$_POST = $post;
			try { do_action('admin_post_ndi_review'); }
			catch (RuntimeException $e) {
				npcink_integration_assert($e->getCode() === $status, 'Unexpected approval result: ' . $e->getCode());
				return $e->getMessage();
			}
			throw new RuntimeException('Missing review handler.');
		};
		$saved_request = array($_GET, $_POST, $_SERVER, $_COOKIE);
		add_filter('wp_die_handler', $die, PHP_INT_MAX);
		try {
			unset($_COOKIE[LOGGED_IN_COOKIE]);
			$attempt(403);
			$_COOKIE[LOGGED_IN_COOKIE] = wp_generate_auth_cookie(get_current_user_id(), time() + 120, 'logged_in');
			$html = $attempt(200);
			npcink_integration_assert(preg_match('/name="_wpnonce" value="([a-zA-Z0-9]+)"/', $html, $match) && strpos($html, 'must-not-leak') === false, 'Unsafe preflight.');
			$post = array('number' => $legacy['asset_number'], '_wpnonce' => $match[1]);
			$attempt(403, array('_wpnonce' => 'invalid') + $post);
			$attempt(409, array('number' => 'other') + $post);
			$wpdb->update($assets_table, array('status' => 'deleted'), array('id' => $legacy_id));
			$attempt(409, $post);
			$wpdb->update($assets_table, array('status' => 'active', 'updated_at' => $legacy['updated_at']), array('id' => $legacy_id));
			$fail_audit = static function ($sql) { return strpos($sql, 'INSERT INTO `' . Npcink_Device_Inventory_V3_Tables::events() . '`') !== false ? 'INSERT INTO deliberately_missing VALUES (1)' : $sql; };
			add_filter('query', $fail_audit);
			$previous = $wpdb->suppress_errors(true);
			try { $attempt(409, $post); }
			finally { remove_filter('query', $fail_audit); $wpdb->suppress_errors($previous); }
			npcink_integration_assert($review_repo->pending($ref, false) && !$identities->list_for_asset($legacy_id) && $observations->list_for_asset($legacy_id, 1, 5)['total'] === 1, 'Audit failure did not roll back.');
			$attempt(200, $post);
			$attempt(403, $post);
		} finally {
			remove_filter('wp_die_handler', $die, PHP_INT_MAX);
			list($_GET, $_POST, $_SERVER, $_COOKIE) = $saved_request;
		}
		$resolved = $inventory_cli('identity --review=' . $ref)[0];
		npcink_integration_assert($resolved['resolvedAt'] && !isset($resolved['preflightUrl']) && !$review_repo->pending($ref, false) && $observations->list_for_asset($legacy_id, 1, 5)['total'] === 2, 'Resolution did not consume exactly one review.');
		$matched = $send($new, '0.4.7');
		npcink_integration_assert($matched['data']['mode'] === 'matched' && intval($matched['data']['asset']['id']) === $legacy_id, 'Subsequent upload missed reviewed asset.');
		echo "Protected approval, rollback and subsequent matching passed.\n";
	} else {
		npcink_integration_assert(!$stored['sealed_input'] && !isset($detail['preflightUrl']), 'Unprotected temporary storage.');
	}
	$wpdb->delete($review_table, array('reference' => $ref));

	// Real REST dispatch and persistence on disposable data only. The separate PHP
	// bootstrap fixture verifies this does not depend on the CLI class being loaded.
	$assistant_token = Npcink_Device_Inventory_Assistant_Auth::create('integration');
	npcink_integration_assert(is_array($assistant_token), 'Assistant token not persisted.');
	$assistant_read = static function ($view, $params = array(), $authorized = true) use ($assistant_token) {
		$request = new WP_REST_Request('GET', '/npcink-device-inventory/v1/assistant/' . $view);
		$request->set_query_params($params);
		if ($authorized) {
			$request->set_header('Authorization', 'Bearer ' . $assistant_token['token']);
		}
		return rest_do_request($request);
	};
	$admin_id = get_current_user_id();
	wp_set_current_user(0);
	try {
		npcink_integration_assert($assistant_read('overview', array(), false)->get_status() === 401, 'Missing credential accepted.');
		foreach (array('overview', 'asset', 'hardware', 'quality', 'value', 'identity', 'changes', 'collection') as $view) {
			$params = $view === 'asset' ? array('id' => (string) $first['id']) : array();
			$response = $assistant_read($view, $params);
			$expected = Npcink_Device_Inventory_Query::read($view, array(), $params['id'] ?? null, new DateTimeImmutable('now', wp_timezone()));
			npcink_integration_assert($response->get_status() === 200 && $response->get_data()['data'] === $expected, 'Assistant mismatch: ' . $view);
		}
		$write = new WP_REST_Request('POST', '/npcink-device-inventory/v1/assistant-tokens');
		$write->set_header('Authorization', 'Bearer ' . $assistant_token['token']);
		npcink_integration_assert(rest_do_request($write)->get_status() === 403, 'Read token granted management.');
	} finally {
		wp_set_current_user($admin_id);
		npcink_integration_assert(Npcink_Device_Inventory_Assistant_Auth::revoke($assistant_token['id']) === true, 'Revoke failed.');
	}
	npcink_integration_assert($assistant_read('overview')->get_status() === 401, 'Revoked credential accepted.');
	$history_asset = $make_asset('computer', 'active');
	foreach (array_merge(array('manual', 'admin', 'import', 'system'), array_fill(0, 32, 'upload')) as $source) {
		npcink_integration_assert($events->create($history_asset['id'], array('event_source' => $source, 'event_type' => 'note', 'message' => 'fixture')), 'History write failed.');
	}
	foreach (array('manual' => 2, 'auto' => 34, '' => 36) as $mode => $total) {
		$request = new WP_REST_Request('GET', '/npcink-device-inventory/v1/assets/' . $history_asset['uuid'] . '/events');
		$request->set_query_params(array('eventMode' => $mode, 'page' => $mode ? 1 : 2, 'pageSize' => 20));
		$response = rest_do_request($request);
		$body = $response->get_data();
		npcink_integration_assert($response->get_status() === 200 && $body['pagination']['totalItems'] === $total && count($body['data']) === ($mode ? min(20, $total) : 16), 'History pagination mismatch.');
	}

} finally {
	global $wpdb;
	foreach ($asset_ids as $id) {
		foreach (array(Npcink_Device_Inventory_V3_Tables::events(), Npcink_Device_Inventory_V3_Tables::observations(), Npcink_Device_Inventory_V3_Tables::identities()) as $table) {
			$wpdb->delete($table, array('asset_id' => $id));
		}
		$wpdb->delete(Npcink_Device_Inventory_V3_Tables::assets(), array('id' => $id));
	}
}

$trend_asset = $make_asset('computer', 'active');
$observe($trend_asset, '2026-11-24 16:30:00', 'shanghai-today');
$observe($trend_asset, '2026-10-26 16:30:00', 'shanghai-window-start');
$observe($trend_asset, '2026-10-26 15:59:59', 'before-window');
$trend_controller = new Npcink_Device_Inventory_Assets_Controller($assets, $identities, $observations, $events, new Npcink_Device_Inventory_Event_Service($events));
$trend_data = $trend_controller->collection_trends_for_date('2026-11-25', new DateTimeZone('Asia/Shanghai'));
$trend_by_day = array();
foreach ($trend_data['collection'] as $row) {
	$trend_by_day[$row['date']] = $row['count'];
}
npcink_integration_assert($trend_data['startDate'] === '2026-10-27' && $trend_data['endDate'] === '2026-11-25' && count($trend_data['collection']) === 30, 'Trend window must be 30 local days ending on the frozen date.');
npcink_integration_assert($trend_by_day['2026-11-25'] === 1, '2026-11-24 16:30:00 UTC must count as 2026-11-25 in Asia/Shanghai.');
npcink_integration_assert($trend_by_day['2026-10-27'] === 1, '2026-10-26 16:30:00 UTC must count as the 30-day window start 2026-10-27.');
npcink_integration_assert($trend_by_day['2026-11-24'] === 0, 'The UTC calendar date must not receive the local early-morning observation.');
npcink_integration_assert(!isset($trend_by_day['2026-10-26']), 'Observations before the local window start must be excluded.');
$observe($trend_asset, '2026-09-06 04:00:00', 'santiago-first-valid-time');
$observe($trend_asset, '2026-09-07 03:30:00', 'santiago-next-day');
$santiago = new DateTimeZone('America/Santiago');
$trend_by_day = array_column($trend_controller->collection_trends_for_date('2026-09-10', $santiago)['collection'], 'count', 'date');
npcink_integration_assert($trend_by_day['2026-09-06'] === 1 && $trend_by_day['2026-09-07'] === 1, 'Santiago midnight DST skipped hour must not shift the next-day bucket.');
$trend_by_day = array_column($trend_controller->collection_trends_for_date('2026-09-06', $santiago)['collection'], 'count', 'date');
npcink_integration_assert($trend_by_day['2026-09-06'] === 1, 'The next local day must be excluded from a trend ending on the DST transition.');
echo "Real collection-trend timezone filtering and bucketing passed.\n";

// Exercise the registered route through Apache, not just the in-process REST dispatcher.
npcink_integration_assert(home_url() === 'http://wordpress', 'Trend HTTP check requires the private Docker hostname.');
$admin = get_user_by('login', 'npcink-e2e-admin');
$app_password = WP_Application_Passwords::create_new_application_password($admin->ID, array('name' => 'Docker trend integration'));
npcink_integration_assert(!is_wp_error($app_password), 'Could not create the disposable REST credential.');
$previous_timezone = get_option('timezone_string');
try {
	update_option('timezone_string', 'Asia/Shanghai');
	$read_http_trends = static function () use ($admin, $app_password) {
		$response = wp_remote_get(add_query_arg('rest_route', '/npcink-device-inventory/v1/analysis/collection-trends', 'http://wordpress/'), array(
			'headers' => array('Authorization' => 'Basic ' . base64_encode($admin->user_login . ':' . $app_password[0])),
			'redirection' => 0,
		));
		npcink_integration_assert(wp_remote_retrieve_response_code($response) === 200, 'Authenticated trend HTTP request did not return 200.');
		$body = json_decode(wp_remote_retrieve_body($response), true);
		npcink_integration_assert(isset($body['data']['collection']) && count($body['data']['collection']) === 30, 'Invalid trend HTTP payload.');
		return array_column($body['data']['collection'], 'count', 'date');
	};
	$now_site = new DateTimeImmutable('now', wp_timezone());
	$local_observed = $now_site->modify('-2 days')->setTime(0, 30);
	$utc_observed = $local_observed->setTimezone(new DateTimeZone('UTC'));
	$local_day = $local_observed->format('Y-m-d');
	$utc_day = $utc_observed->format('Y-m-d');
	$before_http = $read_http_trends();
	$observe($trend_asset, $utc_observed->format('Y-m-d H:i:s'), 'http-site-midnight');
	$after_http = $read_http_trends();
	npcink_integration_assert($local_day !== $utc_day && isset($before_http[$local_day], $before_http[$utc_day], $after_http[$local_day], $after_http[$utc_day]), 'Trend HTTP fixture dates not in the window.');
	npcink_integration_assert($after_http[$local_day] === $before_http[$local_day] + 1 && $after_http[$utc_day] === $before_http[$utc_day], 'Trend HTTP route did not bucket by the configured site date.');
} finally {
	if ($previous_timezone === false) {
		delete_option('timezone_string');
	} else {
		update_option('timezone_string', $previous_timezone);
	}
	WP_Application_Passwords::delete_application_password($admin->ID, $app_password[1]['uuid']);
}
echo "Cross-container HTTP trend bucketing passed.\n";

// Lifecycle tests are deliberately destructive only within the disposable database.
require_once WP_PLUGIN_DIR . '/npcink-device-inventory/admin/partials/npcink-device-inventory-admin-uninstall.php';
require_once WP_PLUGIN_DIR . '/npcink-device-inventory/includes/class-npcink-device-inventory-activator.php';
$tables = array(Npcink_Device_Inventory_V3_Tables::assets(), Npcink_Device_Inventory_V3_Tables::identities(), Npcink_Device_Inventory_V3_Tables::observations(), Npcink_Device_Inventory_V3_Tables::events(), Npcink_Device_Inventory_V3_Tables::name(Npcink_Device_Inventory_V3_Tables::REVIEWS));
$table_exists = static function ($table) use ($wpdb) { return $wpdb->get_var($wpdb->prepare('SHOW TABLES LIKE %s', $wpdb->esc_like($table))) === $table; };
$security_row_count = static function () use ($wpdb) {
	return (int) $wpdb->get_var($wpdb->prepare('SELECT COUNT(*) FROM %i WHERE option_name LIKE %s OR option_name LIKE %s', $wpdb->options, $wpdb->esc_like('npcink_v3_upload_nonce_') . '%', $wpdb->esc_like('npcink_v3_upload_rate_') . '%'));
};
update_option('npcinkXv3XuploadXnonce_sentinel', 'unrelated');
update_option('npcinkXv3XuploadXrate_sentinel', 'unrelated');
$security_before = $security_row_count();
npcink_integration_assert($security_before > 0, 'Token scope fixture did not establish replay/rate rows.');
Npcink_Device_Inventory_Admin_Uninstall::run();
foreach ($tables as $table) { npcink_integration_assert($table_exists($table), 'Default uninstall deleted a table.'); }
npcink_integration_assert($security_row_count() === $security_before, 'Default uninstall removed replay/rate protections.');
$options = Npcink_Device_Inventory_V3_Tables::options();
$options['delete_data_on_uninstall'] = true;
update_option(Npcink_Device_Inventory_V3_Tables::OPTION, $options);
Npcink_Device_Inventory_Admin_Uninstall::run();
foreach ($tables as $table) { npcink_integration_assert(!$table_exists($table), 'Opt-in uninstall retained a table.'); }
npcink_integration_assert(get_option('npcink_device_inventory_schema_revision', null) === null, 'Uninstall retained schema revision.');
npcink_integration_assert($security_row_count() === 0, 'Opt-in uninstall retained replay/rate rows.');
npcink_integration_assert(get_option('npcinkXv3XuploadXnonce_sentinel') === 'unrelated' && get_option('npcinkXv3XuploadXrate_sentinel') === 'unrelated', 'Uninstall wildcard matched unrelated option names.');
delete_option('npcinkXv3XuploadXnonce_sentinel');
delete_option('npcinkXv3XuploadXrate_sentinel');
npcink_integration_assert(Npcink_Device_Inventory_Activator::run() !== false, 'Reinstall failed.');
foreach ($tables as $table) { npcink_integration_assert($table_exists($table), 'Reinstall did not create a table.'); }
$wpdb->query($wpdb->prepare('DROP TABLE %i', Npcink_Device_Inventory_V3_Tables::events()));
npcink_integration_assert(Npcink_Device_Inventory_Activator::run() !== false && $table_exists(Npcink_Device_Inventory_V3_Tables::events()), 'Stale-revision repair failed.');
echo "Real uninstall/reinstall and stale-revision table repair passed.\n";
