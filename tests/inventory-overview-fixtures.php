<?php
// Exercise the real read repositories without a WordPress database.
define('ABSPATH', __DIR__ . '/');
define('ARRAY_A', 'ARRAY_A');
function plugin_dir_path($file) { return dirname($file) . '/'; }
function current_user_can($permission) { return $permission === 'manage_options' && $GLOBALS['allowed']; }
function get_current_blog_id() { return 7; }
function wp_timezone() { return new DateTimeZone('Asia/Shanghai'); }
function current_time($format) { return '2026-12-21'; }
function wp_cache_get($key, $group) { return false; }
function wp_cache_set($key, $value, $group, $ttl = 0) {
	if ($key !== 'list_version') { $GLOBALS['cached'][] = $key; }
}
function wp_json_encode($value) { return json_encode($value); }
function sanitize_text_field($value) { return trim($value); }
function sanitize_key($value) { return $value; }
function is_wp_error($value) { return $value instanceof WP_Error; }
class WP_Error {
	public $status;
	public function __construct($code, $message, $data) { $this->status = $data['status']; }
}
class WP_CLI {
	public static $lines = array();
	public static function error($message) { throw new RuntimeException($message); }
	public static function line($message) { self::$lines[] = $message; }
}
class Inventory_Read_Db {
	public $prefix = 'wp_7_';
	public $last_error = '';
	public $failure = '';
	public $queries = array();
	public $rows = array();
	public $coverage = array('total' => '5', 'collected' => '2', 'secret' => 'private');
	public function prepare($sql, ...$args) {
		$this->queries[] = $sql;
		return $sql;
	}
	public function esc_like($value) { return $value; }
	public function get_col($sql) { return array(); }
	public function get_row($sql, $format) { return $this->failure === 'coverage' ? null : $this->coverage; }
	public function get_var($sql) { $this->last_error = ''; return $this->failure === 'count' ? null : 0; }
	public function get_results($sql, $format) {
		$this->last_error = $this->failure === 'rows' ? 'private database error' : '';
		return $this->rows;
	}
}
function check_read($condition, $message) {
	if (!$condition) { throw new LogicException($message); }
}
require_once __DIR__ . '/../includes/v3/class-npcink-device-inventory-v3-rest.php';
Npcink_Device_Inventory_V3_Rest::load();
require_once __DIR__ . '/../includes/v3/class-npcink-device-inventory-cli.php';
$wpdb = new Inventory_Read_Db();
$cached = array();
foreach (array('permission', 'coverage', 'rows') as $failure) {
	$allowed = $failure !== 'permission';
	$wpdb->failure = $failure;
	try {
		Npcink_Device_Inventory_Cli::overview();
		throw new LogicException('Expected CLI failure: ' . $failure);
	} catch (RuntimeException $error) {
		check_read(strpos($error->getMessage(), 'private') === false, 'Database details leaked');
	}
	check_read(!WP_CLI::$lines && !$cached, 'A failed read produced or cached data');
	check_read($allowed || !$wpdb->queries, 'Permission must precede all queries');
}
$assets = new Npcink_Device_Inventory_Asset_Repository();
$events = new Npcink_Device_Inventory_Event_Repository();
$observations = new Npcink_Device_Inventory_Observation_Repository();
$identities = new Npcink_Device_Inventory_Identity_Repository();
$controller = new Npcink_Device_Inventory_Assets_Controller($assets, $identities, $observations, $events, new Npcink_Device_Inventory_Event_Service($events));
check_read($controller->get_collection_trends(null)->status === 500, 'Trend failure became zero observations');
check_read($identities->list_for_asset(1) === null, 'Identity failure became empty');
foreach (array('count', 'rows') as $failure) {
	$wpdb->last_error = '';
	$wpdb->failure = $failure;
	$page = array('page' => 1, 'pageSize' => 20);
	$request = new class {
		public function get_param($key) { return null; }
	};
	check_read($controller->get_items($request)->status === 500, 'Asset failure became empty');
	check_read($events->list_all($page) === null, 'Event failure became empty');
	check_read($events->list_for_asset(1, 1, 20) === null, 'Asset event failure became empty');
	check_read($observations->list_for_asset(1, 1, 20) === null, 'Observation failure became empty');
	check_read(!$cached, 'Failed list cached');
}
$wpdb = new Inventory_Read_Db();
Npcink_Device_Inventory_Cli::overview();
$data = json_decode(WP_CLI::$lines[0], true);
check_read(count($wpdb->queries) === 2 && strpos($wpdb->queries[0], "a.asset_type = 'computer' AND a.status <> 'deleted'") !== false, 'Coverage scope changed');
check_read($data['siteId'] === 7 && $data['timezone'] === 'Asia/Shanghai', 'Site scope missing');
check_read($data['nonArchivedComputers'] === array('total' => 5, 'withObservation' => 2, 'withoutObservation' => 3), 'Unexpected coverage fields');
check_read(count($data['nonArchivedAssetObservations']['collection']) === 30, 'Missing daily buckets');
$wpdb->coverage = array('total' => '0', 'collected' => '0');
Npcink_Device_Inventory_Cli::overview();
check_read(json_decode(WP_CLI::$lines[1], true)['nonArchivedComputers']['total'] === 0, 'Empty site should not imply healthy');

// The CLI and the full hardware list share this contract; money is not a quality check.
$row = array('id' => 1, 'asset_number' => 'TEST', 'name' => 'Demo', 'department' => 'IT', 'owner_name' => '', 'status' => 'active', 'observed_at' => '2026-01-01 00:00:00', 'purchase_price' => 0);
$summary = array('cpu' => 'Test CPU', 'disk_bytes' => 256, 'memory_bytes' => 8);
check_read(Npcink_Device_Inventory_Facts::quality($row, array(), $summary, array())['missing'] === array('责任人'), 'Active owner missing');
$row['status'] = 'retired';
check_read(!Npcink_Device_Inventory_Facts::quality($row, array(), $summary, array())['missing'], 'Retired assets do not require an owner or positive money');
$row['observed_at'] = null;
$manual = Npcink_Device_Inventory_Facts::quality($row, array('manualHardware' => array('cpu' => 'manual')), array(), array());
check_read($manual['source'] === 'manual' && $manual['missing'] === array('采集快照', '内存', '硬盘'), 'Manual facts must not imply collection');
$disk = array('model' => 'SSD', 'size' => 100, 'serial' => 'private');
$snapshot = array('hardwareUuid' => 'private-uuid', 'baseboard' => array('serial' => 'private'),
	'disks' => array($disk, $disk, array('mount' => '/', 'fsType' => 'ext4', 'name' => 'private')));
$row['hardware_json'] = json_encode($snapshot);
$row['summary_json'] = '{}';
$row['metadata_json'] = json_encode(array('finance' => array('financial_residual_mode' => 'manual'), 'purchase' => array('order_time' => 'private')));
$row['asset_type'] = 'computer';
$row['residual_value'] = 250;
$row['financial_residual_value'] = 0;
$row['owner_name'] = 'private';
$hardware = Npcink_Device_Inventory_Facts::computer($row, new DateTimeImmutable(), 'hardware');
check_read(count($hardware['hardware']['disks']) === 2 && $hardware['ownerAssigned'] && !$hardware['hardware']['boardModel'], 'Count physical disks, not volumes or serial numbers');
$value = Npcink_Device_Inventory_Facts::value($row);
check_read($value['configuredResidualMode'] === 'manual' && $value['recordedFinancialResidualValue'] === 0.0 && $value['secondHandMarketValue'] === 250.0, 'Manual zero and market price must stay separate');
$repo = new class {
	public function audit_claims($observed) {
		return array(array('asset_id' => 2, 'identity_type' => 'system_uuid_v2', 'identity_value' => $observed[1][0]['value'], 'is_primary' => 1));
	}
};
$identity = Npcink_Device_Inventory_Facts::identities(array($row), $repo)[0];
check_read(!$identity['registered'] && $identity['observed'] === array(array('type' => 'system_uuid_v2', 'ownerAssetId' => 2, 'match' => 'other')), 'Do not silently reassign other claims');
check_read(strpos(json_encode(array($identity, $value, $hardware)), 'private') === false, 'Leaked private field');
$wpdb->failure = 'rows';
check_read(Npcink_Device_Inventory_Facts::identities(array($row), $identities) === null, 'Failed claim lookup became no claims');
foreach (array(array('limit' => '26'), array('limit' => '0'), array('after' => '1'), array('after' => '5', 'through' => '4')) as $bad_options) {
	try {
		Npcink_Device_Inventory_Cli::collection(array(), $bad_options);
		throw new LogicException('Bad CLI cursor accepted');
	} catch (RuntimeException $error) {
		check_read(count(WP_CLI::$lines) === 2, 'Invalid query emitted results');
	}
}
$wpdb = new Inventory_Read_Db();
foreach (array(array('reviews' => true, 'review' => 'REV-123456ABCDEF'), array('review' => 'not-an-id'), array('reviews' => true, 'simulate' => true), array('since' => '1h'), array('reviews' => true, 'since' => '8d'), array('reviews' => true, 'limit' => '26')) as $bad_options) {
	try {
		Npcink_Device_Inventory_Cli::identity(array(), $bad_options);
		throw new LogicException('Bad review options accepted');
	} catch (RuntimeException $error) {
		check_read(!$wpdb->queries, 'Invalid review query reached storage');
	}
}
$allowed = false;
try {
	Npcink_Device_Inventory_Cli::identity(array(), array('reviews' => true));
	throw new LogicException('Unauthorized review query');
} catch (RuntimeException $error) {
	check_read(!$wpdb->queries, 'Unauthorized review query reached storage');
}
$allowed = true;
Npcink_Device_Inventory_Cli::identity(array(), array('reviews' => true, 'since' => '1h'));
check_read(json_decode(end(WP_CLI::$lines), true)['items'] === array() && count($wpdb->queries) === 1, 'Empty review list failed');


// Exercise both adapters with the same repositories and no WordPress HTTP server.
function rest_ensure_response($value) { return $value; }
$assistant = new Npcink_Device_Inventory_Assistant_Controller();
$request = new class {
	public $view;
	public $params = array();
	public function get_query_params() { return $this->params; }
	public function get_url_params() { return array('view' => $this->view); }
	public function get_param($key) { return $this->params[$key] ?? null; }
};
foreach (array('overview', 'collection', 'quality', 'hardware', 'identity', 'changes', 'value', 'asset') as $view) {
	$request->view = $view;
	$request->params = $view === 'asset' ? array('id' => '42') : array();
	$wpdb = new Inventory_Read_Db();
	if ($view === 'asset') {
		$wpdb->rows = array(array('id' => 42) + $row);
	}
	$remote = $assistant->read($request);
	$queries = $wpdb->queries;
	$wpdb->queries = array();
	Npcink_Device_Inventory_Cli::$view($view === 'asset' ? array('42') : array(), array());
	$local = json_decode(end(WP_CLI::$lines), true);
	unset($local['schemaVersion'], $local['siteId'], $local['generatedAt'], $local['timezone']);
	check_read($remote['data'] === $local && $queries === $wpdb->queries, 'Adapter mismatch: ' . $view);
}
$wpdb = new Inventory_Read_Db();
check_read($assistant->read($request)->status === 400, 'Missing single asset became success');
$request->view = 'hardware';
$request->params = array('limti' => '1');
check_read($assistant->read($request)->status === 400, 'Unknown filter silently expanded query');
$request->params = array();
$wpdb->failure = 'rows';
check_read($assistant->read($request)->status === 500, 'Query failure returned an empty list');
echo "Inventory facts, bounds, adapter parity and read failures passed.\n";
