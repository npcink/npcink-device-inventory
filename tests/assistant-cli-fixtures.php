<?php
define('ABSPATH', __DIR__ . '/');
function plugin_dir_path($file) { return dirname($file) . '/'; }
require_once __DIR__ . '/../includes/v3/class-npcink-device-inventory-v3-rest.php';
Npcink_Device_Inventory_V3_Rest::load();
if (!is_callable(array('Npcink_Device_Inventory_Query', 'read')) || class_exists('Npcink_Device_Inventory_Cli')) throw new Exception('REST must work without WP-CLI');
class WP_Error {
 public $code;
 public function __construct($code, $message, $data) { $this->code = $code; }
}
function rest_ensure_response($result) { return $result; }
function current_user_can($capability) { return false; }
function wp_cache_delete($key, $group) {}
$wpdb = new class {
 public $options = 'test_options';
 public $busy = false;
 public $last_error = '';
 public function prepare($sql, $key) { return $sql; }
 public function get_var($sql) { return $this->busy ? 0 : 1; }
};
$options = array();
function get_option($key, $default = array()) { return $GLOBALS['options'][$key] ?? $default; }
function update_option($key, $value, $autoload) {
 if (!empty($GLOBALS['fail']) || $autoload) return false;
 $GLOBALS['options'][$key] = $value;
 return true;
}
function sanitize_text_field($value) { return trim($value); }
function current_time($format) { return '2026-12-21 12:00:00'; }
$auth = Npcink_Device_Inventory_Assistant_Auth::class;
$controller = new Npcink_Device_Inventory_Assistant_Controller();
$wpdb->busy = true;
if ($auth::create() !== null || $options) throw new Exception('Busy lock must block writes');
$wpdb->busy = false;
$fail = true;
if ($auth::create() !== null || $options) throw new Exception('Failed create returned a credential');
$fail = false;
$created=Npcink_Device_Inventory_Assistant_Auth::create('test');
if (strpos($created['token'], 'ndi_ai_') !== 0) throw new Exception('token prefix');
$r = new class($created['token']) {
 private $token;
 public function __construct($token) { $this->token = $token; }
 public function get_header($name) { return $name === 'authorization' ? 'Bearer ' . $this->token : ''; }
};
if (!Npcink_Device_Inventory_Assistant_Auth::authenticate($r)) throw new Exception('token rejected');
$bad=new class { public function get_header($name){return 'Bearer ndi_ai_bad';} };
if (Npcink_Device_Inventory_Assistant_Auth::authenticate($bad)) throw new Exception('invalid token accepted');
$fail = true;
if ($auth::revoke($created['id']) !== null || !$auth::authenticate($r)) throw new Exception('Failed revoke reported success');
if ($controller->admin() === true || $controller->permission($bad) === true || $controller->permission($r) !== true) throw new Exception('Permission separation');
$fail = false;
if (!Npcink_Device_Inventory_Assistant_Auth::revoke($created['id'])) throw new Exception('revoke failed');
if (Npcink_Device_Inventory_Assistant_Auth::authenticate($r)) throw new Exception('revoked token accepted');
if ($controller->permission($r) === true || $auth::revoke('missing') !== false) throw new Exception('Revocation or missing ID');
$wpdb->last_error = 'failure';
if (!($controller->list() instanceof WP_Error)) throw new Exception('Read error became empty');
echo "Assistant token fixture passed.\n";
