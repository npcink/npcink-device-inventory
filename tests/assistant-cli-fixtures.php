<?php
define('ABSPATH', __DIR__ . '/');
if (!class_exists('WP_Error')) { class WP_Error { public $code; public function __construct($c){$this->code=$c;} } }
require_once __DIR__ . '/../includes/v3/class-npcink-device-inventory-assistant-auth.php';
$options=[]; function get_option($key,$default=[]) { global $options; return $options[$key] ?? $default; } function update_option($key,$value,$autoload=true) { global $options; $options[$key]=$value; return true; } function sanitize_text_field($v){return trim((string)$v);} function current_time($f){return '2026-12-21 12:00:00';} function wp_generate_password($n,$s=false,$e=false){return str_repeat('x',$n);} function wp_json_encode($v,$o=0){return json_encode($v,$o);} function is_wp_error($v){return $v instanceof WP_Error;}
$created=Npcink_Device_Inventory_Assistant_Auth::create('test');
if (!str_starts_with($created['token'],'ndi_ai_')) throw new Exception('token prefix');
$r=new class($created['token']) { public function __construct(private $token){} public function get_header($name){return $name==='authorization'?'Bearer '.$this->token:'';} };
if (!Npcink_Device_Inventory_Assistant_Auth::authenticate($r)) throw new Exception('token rejected');
$bad=new class { public function get_header($name){return 'Bearer ndi_ai_bad';} };
if (Npcink_Device_Inventory_Assistant_Auth::authenticate($bad)) throw new Exception('invalid token accepted');
if (!Npcink_Device_Inventory_Assistant_Auth::revoke($created['id'])) throw new Exception('revoke failed');
if (Npcink_Device_Inventory_Assistant_Auth::authenticate($r)) throw new Exception('revoked token accepted');
echo "Assistant token fixture passed.\n";
