<?php
// Explicit local input only. No WordPress bootstrap, database or write operation.
if (PHP_SAPI !== 'cli') {
	exit;
}
if (!defined('ABSPATH')) {
	define('ABSPATH', __DIR__ . '/');
}
require_once __DIR__ . '/../includes/v3/services/class-npcink-device-inventory-device-identity-service.php';

final class Npcink_Identity_Snapshot_Page
{
	public $rows = array();

	public function inventory_page($after, $through, $limit, $view)
	{
		$items = array_slice($this->rows, $after, $limit);
		$next = $after + count($items);
		return array('items' => $items, 'pagination' => array('throughAssetId' => count($this->rows),
			'nextAfterAssetId' => $next < count($this->rows) ? $next : null));
	}
}

function npcink_preflight_check($valid)
{
	if (!$valid) {
		throw new RuntimeException('Invalid backup, ambiguous reference or missing target.');
	}
}

function npcink_identity_preflight($data, $pairs)
{
	npcink_preflight_check($data['schema'] === 'npcink-device-inventory/v3-admin-export' && $pairs);
	$service = new Npcink_Device_Inventory_Device_Identity_Service();
	$assets = $claims = $owners = $latest = $counts = $uploads = array();
	foreach ($data['assets'] as $asset) {
		$id = $asset['id'];
		npcink_preflight_check(is_int($id) && $id > 0 && !isset($assets[$id]) && !empty($asset['uuid']));
		$assets[$id] = $asset;
	}
	foreach (array('identities', 'observations', 'events') as $section) {
		foreach ($data[$section] as $row) {
			$id = $row['assetId'];
			npcink_preflight_check(isset($assets[$id]) && $assets[$id]['uuid'] === $row['assetUuid'] && $assets[$id]['assetNumber'] === $row['assetNumber']);
			if ($section === 'identities') {
				foreach ($row['identities'] as $claim) {
					$key = $claim['identityType'] . ':' . $claim['identityValue'];
					npcink_preflight_check(!isset($owners[$key]));
					$owners[$key] = $id;
					$claims[$id][] = $key;
				}
			} elseif ($section === 'events') {
				if ($row['eventType'] === 'observation_received') {
					$uploads[$id] = ($uploads[$id] ?? 0) + 1;
				}
			} else {
				$counts[$id] = ($counts[$id] ?? 0) + 1;
				npcink_preflight_check(is_array($row['hardware']) && !empty($row['observedAt']));
				if (!isset($latest[$id]) || $latest[$id]['observedAt'] < $row['observedAt']) {
					$latest[$id] = $row;
				} elseif ($latest[$id]['observedAt'] === $row['observedAt']) {
					npcink_preflight_check($latest[$id]['hardware'] === $row['hardware']);
				}
			}
		}
	}
	$page = new Npcink_Identity_Snapshot_Page();
	foreach ($latest as $id => $row) {
		if ($assets[$id]['assetType'] === 'computer' && $assets[$id]['status'] !== 'deleted') {
			$page->rows[$id] = array('id' => $id, 'hardware_json' => json_encode($row['hardware'], JSON_THROW_ON_ERROR));
		}
	}
	ksort($page->rows);
	$result = array();
	foreach ($pairs as $pair) {
		npcink_preflight_check(preg_match('/^([1-9][0-9]*):([1-9][0-9]*)$/D', $pair, $parts));
		$old = intval($parts[1]);
		$new = intval($parts[2]);
		npcink_preflight_check($old !== $new && isset($page->rows[$old], $page->rows[$new]));
		$incoming = $latest[$new]['hardware'];
		$candidates = $service->candidates($page, array($new => $incoming));
		npcink_preflight_check(isset($candidates[$new]));
		$matches = $candidates[$new];
		$ids = $service->identities(array('asset' => array('hardware' => $incoming)));
		$verified = !empty($ids);
		foreach ($ids as $identity) {
			$verified = $verified && ($owners[$identity['type'] . ':' . $identity['value']] ?? null) === $new;
		}
		$signals = $service->compare_hardware($latest[$old]['hardware'], $incoming);
		$unique = array_column($matches, 'assetId') === array($old);
		$result[] = array('pair' => $pair,
			'assetNumbers' => array($assets[$old]['assetNumber'], $assets[$new]['assetNumber']),
			'statuses' => array($assets[$old]['status'], $assets[$new]['status']),
			'oldObservations' => $counts[$old], 'eventCountDiffers' => $counts[$new] !== ($uploads[$new] ?? 0),
			'uniqueCandidate' => $unique, 'newClaimsVerified' => $verified,
			'oldClaims' => count($claims[$old] ?? array()), 'newClaims' => count($claims[$new] ?? array()),
			'newObservations' => $counts[$new], 'newUploadEvents' => $uploads[$new] ?? 0,
			'fallback' => !$matches ? 'none' : ($unique && $service->corroborated($signals) ? 'corroborated' : 'review'),
			'signals' => $signals);
	}
	return $result;
}

if (realpath($argv[0] ?? '') !== __FILE__) {
	return;
}

set_error_handler(static function () { throw new RuntimeException('Invalid input.'); });
try {
	$data = json_decode(stream_get_contents(STDIN), true, 512, JSON_THROW_ON_ERROR);
	$report = npcink_identity_preflight($data, array_slice($argv, 1));
	fwrite(STDOUT, json_encode($report, JSON_THROW_ON_ERROR) . PHP_EOL);
} catch (Throwable $error) {
	fwrite(STDERR, "Preflight stopped: check export and OLD_ID:NEW_ID pairs.\n");
	exit(1);
}
