<?php
if (!defined('ABSPATH')) { exit; }
class Npcink_Device_Inventory_Assistant_Auth {
 public const OPTION = 'npcink_device_inventory_v3_assistant_tokens';
 public static function create($name='Local AI') { $raw='ndi_ai_'.bin2hex(random_bytes(24)); $tokens=self::all(); $tokens[]=['id'=>substr(hash('sha256',$raw),0,12),'name'=>sanitize_text_field($name),'hash'=>hash('sha256',$raw),'enabled'=>true,'created_at'=>current_time('mysql')]; update_option(self::OPTION,$tokens,false); return ['token'=>$raw,'id'=>end($tokens)['id'],'name'=>$name]; }
 public static function all() { $v=get_option(self::OPTION,[]); return is_array($v)?array_values($v):[]; }
 public static function public_all() { return array_map(static fn($t)=>['id'=>(string)($t['id']??''),'name'=>(string)($t['name']??''),'enabled'=>!empty($t['enabled']),'createdAt'=>(string)($t['created_at']??'')],self::all()); }
 public static function revoke($id) { $found=false;$next=[];foreach(self::all() as $t){if(($t['id']??'')===$id){$t['enabled']=false;$found=true;}$next[]=$t;} if($found) update_option(self::OPTION,$next,false); return $found; }
 public static function authenticate($request) { $header=$request->get_header('authorization'); if(!is_string($header)||!preg_match('/^Bearer\s+(ndi_ai_[A-Za-z0-9]+)$/',$header,$m)) return false; $hash=hash('sha256',$m[1]);foreach(self::all() as $t){if(!empty($t['enabled'])&&!empty($t['hash'])&&hash_equals($t['hash'],$hash)) return true;} return false; }
}
