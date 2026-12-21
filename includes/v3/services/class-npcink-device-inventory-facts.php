<?php

if (!defined('ABSPATH')) {
	exit;
}

/** Explicit fields only. Never return the source payload, identities, IPs or owner names. */
class Npcink_Device_Inventory_Facts
{
	private static function decode($json)
	{
		if ($json === null || $json === '') {
			return array();
		}
		$value = json_decode($json, true);
		if (!is_array($value)) {
			throw new UnexpectedValueException('Invalid inventory record.');
		}
		return $value;
	}

	private static function text(...$values)
	{
		foreach ($values as $value) {
			if ((is_string($value) || is_numeric($value)) && trim((string) $value) !== '') {
				return trim((string) $value);
			}
		}
		return '';
	}

	private static function capacity($summary, ...$sources)
	{
		if (is_numeric($summary) && $summary > 0) {
			return intval($summary);
		}
		foreach ($sources as $items) {
			if (is_array($items) && isset($items[0])) {
				$bytes = 0;
				foreach ($items as $item) {
					if (isset($item['size']) && is_numeric($item['size']) && $item['size'] > 0) {
						$bytes += intval($item['size']);
					}
				}
				return $bytes ?: null;
			}
		}
		return null;
	}

	private static function graphics($summary, $hardware)
	{
		$virtual = '/orayidd|virtual\\s+(display|graphics|monitor)|remote\\s+display|iddsample|parsec.*display/i';
		foreach ((array) ($hardware['graphics']['controllers'] ?? array()) as $item) {
			$model = self::text($item['model'] ?? null);
			$vendor = self::text($item['vendor'] ?? null);
			if ($model !== '' && !preg_match($virtual, $model)) {
				return $vendor && stripos($model, $vendor) !== 0 ? $vendor . ' ' . $model : $model;
			}
		}
		$model = self::text($summary['graphics'] ?? null);
		return preg_match($virtual, $model) ? '' : $model;
	}

	private static function observation($row)
	{
		return self::hardware(self::decode($row['summary_json']), self::decode($row['hardware_json']));
	}

	private static function hardware($s, $h)
	{
		$memory = self::capacity($s['memory_bytes'] ?? null, $h['memory']['modules'] ?? null, $h['memory'] ?? null, $h['mem'] ?? null, $h['memLayout'] ?? null);
		return array(
			'platform' => self::text($s['platform'] ?? null, $h['os']['platform'] ?? null),
			'cpu' => self::text($s['cpu'] ?? null, $h['cpu']['brand'] ?? null, $h['cpu']['model'] ?? null, $h['cpu']['manufacturer'] ?? null),
			'memoryBytes' => $memory ?: self::capacity($h['memory']['system']['total'] ?? $h['mem']['total'] ?? null),
			'diskBytes' => self::capacity($s['disk_bytes'] ?? null, $h['disks'] ?? null, $h['disk'] ?? null, $h['diskLayout'] ?? null),
			'model' => self::text($h['baseboard']['model'] ?? null, $h['system']['model'] ?? null, $s['device_model'] ?? null, $s['deviceModel'] ?? null),
			'graphics' => self::graphics($s, $h),
		);
	}

	private static function components($snapshot)
	{
		$board = $snapshot['baseboard'] ?? array();
		$disks = array();
		foreach (array('disks', 'disk', 'diskLayout') as $key) {
			if (!isset($snapshot[$key][0]) || !is_array($snapshot[$key])) {
				continue;
			}
			foreach ($snapshot[$key] as $disk) {
				if (!is_array($disk)) {
					throw new UnexpectedValueException('Invalid disk.');
				}
				// Match the detail view: a filesystem volume alone is not a physical disk.
				if ((!empty($disk['mount']) || !empty($disk['fsType'])) && self::text(
					$disk['model'] ?? null, $disk['serialNum'] ?? null, $disk['serial'] ?? null,
					$disk['interfaceType'] ?? null, $disk['pnpDeviceId'] ?? null
				) === '') {
					continue;
				}
				$disks[] = array(
					'model' => self::text($disk['model'] ?? null, $disk['name'] ?? null),
					'sizeBytes' => self::capacity($disk['size'] ?? null),
					'media' => self::text($disk['type'] ?? null, $disk['mediaType'] ?? null),
					'interface' => self::text($disk['interfaceType'] ?? null, $disk['interface'] ?? null),
				);
			}
			break;
		}
		return array(
			'boardManufacturer' => self::text($board['manufacturer'] ?? null),
			'boardModel' => self::text($board['model'] ?? null, $board['product'] ?? null),
			'disks' => $disks,
		);
	}

	public static function identity_comparison($rows, $compare)
	{
		$service = new Npcink_Device_Inventory_Device_Identity_Service();
		return array(
			'otherAssetId' => $compare,
			'collectorVersions' => array_map(static function ($row) {
				$version = self::decode($row['hardware_json'])['collection']['collector']['version'] ?? null;
				return is_string($version) && preg_match('/^[0-9]{1,4}(?:\.[0-9]{1,4}){1,3}$/D', $version) ? $version : null;
			}, $rows),
			'observedAt' => array_map(static function ($row) {
				return $row['observed_at'] ? str_replace(' ', 'T', $row['observed_at']) . 'Z' : null;
			}, $rows),
			'signals' => count($rows) === 2 ? $service->compare_hardware(self::decode($rows[0]['hardware_json']), self::decode($rows[1]['hardware_json'])) : null,
		);
	}

	public static function identities($rows, $repository)
	{
		$service = new Npcink_Device_Inventory_Device_Identity_Service();
		$observed = array();
		foreach ($rows as $row) {
			$observed[$row['id']] = $service->identities(array('asset' => array('hardware' => self::decode($row['hardware_json']))));
		}
		$claims = $repository->audit_claims($observed);
		if ($claims === null) {
			return null;
		}
		$owners = array();
		$registered = array();
		$legacy = array();
		foreach ($claims as $claim) {
			$type = $claim['identity_type'];
			if (in_array($type, array('device_uuid_v1', 'fallback_device_v1'), true)) {
				$legacy[intval($claim['asset_id'])] = true;
			}
			if (!in_array($type, Npcink_Device_Inventory_Identity_Repository::ALLOWED_TYPES, true)) {
				continue;
			}
			$id = intval($claim['asset_id']);
			$owners[$type][$claim['identity_value']] = $id;
			$registered[$id][] = array('type' => $type, 'primary' => (bool) $claim['is_primary']);
		}
		$result = array();
		foreach ($rows as $row) {
			$id = intval($row['id']);
			$evidence = array();
			foreach ($observed[$id] as $identity) {
				$type = $identity['type'];
				$owner = $owners[$type][$identity['value']] ?? null;
				$evidence[] = array('type' => $type, 'ownerAssetId' => $owner,
					'match' => $owner === null ? 'unclaimed' : ($owner === $id ? 'self' : 'other'));
			}
			$result[] = array('assetId' => $id, 'assetNumber' => $row['asset_number'],
				'observedAt' => $row['observed_at'] ? str_replace(' ', 'T', $row['observed_at']) . 'Z' : null,
				'hasLegacyClaims' => isset($legacy[$id]),
				'registered' => $registered[$id] ?? array(), 'observed' => $evidence);
		}
		return $result;
	}

	public static function value($row)
	{
		$metadata = self::decode($row['metadata_json']);
		$mode = $metadata['finance']['financial_residual_mode'] ?? null;
		$date = self::text($metadata['purchase']['order_time'] ?? null);
		return array(
			'assetId' => intval($row['id']), 'assetNumber' => $row['asset_number'], 'assetType' => $row['asset_type'],
			'department' => $row['department'], 'status' => $row['status'],
			'purchasePrice' => floatval($row['purchase_price']), 'secondHandMarketValue' => floatval($row['residual_value']),
			'purchaseDate' => preg_match('/^\d{4}-\d{2}-\d{2}(?:[ T]\d{2}:\d{2}(?::\d{2})?)?$/D', $date) ? $date : null,
			'recordedFinancialResidualValue' => floatval($row['financial_residual_value']),
			'configuredResidualMode' => in_array($mode, array('auto', 'manual'), true) ? $mode : null,
		);
	}

	public static function computer($row, $now, $view)
	{
		$time = null;
		if ($row['observed_at']) {
			$time = DateTimeImmutable::createFromFormat('!Y-m-d H:i:s', $row['observed_at'], new DateTimeZone('UTC'));
			if (!$time || $time->format('Y-m-d H:i:s') !== $row['observed_at']) {
				throw new UnexpectedValueException('Invalid observation time.');
			}
		}
		$days = $time ? max(0, (int) floor(($now->getTimestamp() - $time->getTimestamp()) / 86400)) : null;
		$item = array(
			'assetId' => intval($row['id']), 'assetNumber' => $row['asset_number'],
			'department' => $row['department'], 'status' => $row['status'],
			'observedAt' => $time ? $time->format(DATE_ATOM) : null, 'ageDays' => $days,
			'attention' => $days === null || $days > 30,
		);
		if ($view === 'collection') {
			return $item;
		}
		$quality = self::quality($row, self::decode($row['metadata_json']), self::decode($row['summary_json']), self::decode($row['hardware_json']));
		$item['missing'] = $quality['missing'];
		if ($view === 'hardware') {
			$item['ownerAssigned'] = trim($row['owner_name']) !== '';
		}
		if ($view === 'asset' || $view === 'hardware') {
			$item['hardware'] = $quality['hardware'];
			$item['hardwareSource'] = $quality['source'];
		}
		return $item;
	}

	private static function current_hardware($metadata, $summary, $snapshot)
	{
		$source = $summary || $snapshot ? 'observation' : 'none';
		if ($source === 'none' && !empty($metadata['manualHardware']) && is_array($metadata['manualHardware'])) {
			$source = 'manual';
			$summary = $metadata['manualHardware'];
			$snapshot = $summary['raw'] ?? array();
		}
		$hardware = self::hardware($summary, $snapshot);
		return array($source, $hardware, $snapshot);
	}

	public static function planning($row)
	{
		list($source, $hardware) = self::current_hardware(self::decode($row['metadata_json']), self::decode($row['summary_json']), self::decode($row['hardware_json']));
		$item = self::value($row);
		unset($item['secondHandMarketValue']);
		return $item + array('hardwareSource' => $source, 'memoryBytes' => $hardware['memoryBytes'], 'diskBytes' => $hardware['diskBytes']);
	}

	public static function quality($row, $metadata, $summary, $snapshot)
	{
		list($source, $hardware, $snapshot) = self::current_hardware($metadata, $summary, $snapshot);
		$hardware += self::components($snapshot);
		$present = array(
			'资产编号' => trim($row['asset_number']) !== '', '资产名称' => trim($row['name']) !== '',
			'具体部门' => !in_array(trim($row['department']), array('', '未分配', '默认'), true),
			'责任人' => $row['status'] !== 'active' || trim($row['owner_name']) !== '',
			'采集快照' => !empty($row['observed_at']), 'CPU' => $hardware['cpu'] !== '',
			'内存' => $hardware['memoryBytes'] > 0, '硬盘' => $hardware['diskBytes'] > 0,
		);
		return array('missing' => array_keys($present, false, true), 'source' => $source, 'hardware' => $hardware);
	}

	/** The repository orders by observed_at DESC, then id DESC within each asset. */
	public static function changes($page)
	{
		$groups = array();
		foreach ($page['items'] as $row) {
			$groups[$row['asset_id']][] = $row;
		}
		$result = array();
		foreach ($page['assetIds'] as $id) {
			$pair = $groups[$id] ?? array();
			$changes = array();
			$compared = array();
			if (count($pair) === 2) {
				$previous = self::observation($pair[1]);
				foreach (self::observation($pair[0]) as $field => $after) {
					$before = $previous[$field];
					if ($before === null || $after === null || $before === '' || $after === '') {
						continue;
					}
					$compared[] = $field;
					if (strcasecmp((string) $before, (string) $after) !== 0) {
						$changes[] = compact('field', 'before', 'after');
					}
				}
			}
			$result[] = array('assetId' => $id, 'observations' => array_map(static function ($row) {
				return array('id' => intval($row['id']), 'observedAt' => str_replace(' ', 'T', $row['observed_at']) . 'Z');
			}, $pair), 'compared' => $compared, 'changes' => $changes);
		}
		return $result;
	}
}
