<?php
if (!defined('ABSPATH')) { exit; }
class Npcink_Device_Inventory_Assistant_Controller {
	public function register_routes() {
		register_rest_route('npcink-device-inventory/v1','/assistant/(?P<view>overview|collection|asset|quality|changes|hardware|identity|value)', ['methods'=>WP_REST_Server::READABLE,'callback'=>[$this,'read'],'permission_callback'=>[$this,'permission']]);
		register_rest_route('npcink-device-inventory/v1','/assistant-tokens', ['methods'=>WP_REST_Server::CREATABLE,'callback'=>[$this,'create'],'permission_callback'=>[$this,'admin']]);
		register_rest_route('npcink-device-inventory/v1','/assistant-tokens', ['methods'=>WP_REST_Server::READABLE,'callback'=>[$this,'list'],'permission_callback'=>[$this,'admin']]);
		register_rest_route('npcink-device-inventory/v1','/assistant-tokens/(?P<id>[a-f0-9]{12})', ['methods'=>WP_REST_Server::DELETABLE,'callback'=>[$this,'revoke'],'permission_callback'=>[$this,'admin']]);
	}
	public function admin(){return current_user_can('manage_options')?true:Npcink_Device_Inventory_V3_Response::error('forbidden','Administrator permission is required.',403);}
	public function permission($request){return Npcink_Device_Inventory_Assistant_Auth::authenticate($request)?true:Npcink_Device_Inventory_V3_Response::error('assistant_auth_required','A valid read-only assistant token is required.',401);}
	public function read($request) {
		$view = $request->get_url_params()['view'];
		$allowed = array('limit', 'after', 'through', 'compare', 'history', 'simulate', 'reviews', 'review', 'since', 'before');
		$options = array();
		foreach ($allowed as $key) {
			$value = $request->get_param($key);
			if ($value === null) continue;
			if (!is_scalar($value)) return Npcink_Device_Inventory_V3_Response::error('invalid_parameter', 'Invalid parameter.', 400);
			if (in_array($key, array('history', 'simulate', 'reviews'), true)) {
				if (!in_array($value, array(true, '1', 1, 'true'), true)) return Npcink_Device_Inventory_V3_Response::error('invalid_parameter', "Invalid $key.", 400);
				$options[$key] = true;
			} else {
				$options[$key] = is_scalar($value) ? (string) $value : $value;
			}
		}
		$id = $request->get_param('id');
		if ($id !== null && (!is_scalar($id) || !in_array($view, array('asset', 'changes', 'hardware', 'identity', 'value'), true))) {
			return Npcink_Device_Inventory_V3_Response::error('invalid_parameter', 'This view does not accept an asset ID.', 400);
		}
		if ($id !== null) $id = (string) $id;
		try {
			$now = new DateTimeImmutable('now', wp_timezone());
			$data = Npcink_Device_Inventory_Query::read($view, $options, $id, $now);
		} catch (InvalidArgumentException $error) {
			return Npcink_Device_Inventory_V3_Response::error('invalid_parameter', $error->getMessage(), 400);
		} catch (UnexpectedValueException $error) {
			return Npcink_Device_Inventory_V3_Response::error('invalid_inventory_record', 'Invalid inventory record.', 500);
		}
		if ($data === null) return Npcink_Device_Inventory_V3_Response::error('assistant_query_failed', 'Inventory query failed.', 500);
		return rest_ensure_response(array('schemaVersion' => 1, 'siteId' => get_current_blog_id(), 'generatedAt' => $now->format(DATE_ATOM), 'timezone' => $now->getTimezone()->getName(), 'data' => $data));
	}

	private function token_response($data)
	{
		if ($data === null) {
			return Npcink_Device_Inventory_V3_Response::error('token_storage_failed', 'Could not access assistant tokens.', 500);
		}
		return rest_ensure_response(array('data' => $data));
	}

	public function create($request)
	{
		$params = $request->get_json_params();
		$name = $params['name'] ?? 'Local AI';
		if (!is_string($name) || strlen($name) > 320) {
			return Npcink_Device_Inventory_V3_Response::error('invalid_parameter', 'Invalid token name.', 400);
		}
		return $this->token_response(Npcink_Device_Inventory_Assistant_Auth::create(trim($name) ?: 'Local AI'));
	}

	public function list()
	{
		return $this->token_response(Npcink_Device_Inventory_Assistant_Auth::public_all());
	}

	public function revoke($request)
	{
		$result = Npcink_Device_Inventory_Assistant_Auth::revoke($request->get_url_params()['id']);
		if ($result === false) {
			return Npcink_Device_Inventory_V3_Response::error('token_not_found', 'Assistant token not found.', 404);
		}
		return $this->token_response($result ? array('success' => true) : null);
	}
}
