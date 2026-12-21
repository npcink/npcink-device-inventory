<?php
require_once __DIR__ . '/observation-ingest-fixtures.php';
require_once __DIR__ . '/../scripts/identity-preflight.php';

// Synthetic shapes only; no real asset identifiers or hardware values.
$data = array('schema' => 'npcink-device-inventory/v3-admin-export', 'assets' => array(), 'events' => array(), 'identities' => array(), 'observations' => array());
$calculator = new Npcink_Device_Inventory_Device_Identity_Service();
foreach (array('parts', 'twinA', 'twinB', 'repair') as $index => $kind) {
	$old_id = 101 + 2 * $index;
	$new_id = $old_id + 1;
	$mac = sprintf('00:11:22:33:44:%02d', $index);
	$board = array('manufacturer' => 'Fixture', 'model' => 'Same Board', 'serial' => 'Default string');
	$before = array('baseboard' => $board, 'cpu' => array('brand' => 'Gen Intel® Core™ i5-12345F'), 'network' => array(array('mac' => $mac)),
		'memory' => array(array('serialNum' => 'private-a'), array('serialNum' => 'private-b')), 'disks' => array(array('serialNum' => 'private-d')));
	$after = array('baseboard' => $board, 'processors' => array(array('name' => '12th Gen Intel(R) Core(TM) i5-12345F')),
		'network' => array('identityInterfaces' => array(array('pnpDeviceId' => 'PCI\\TEST', 'permanentAddress' => $mac))));
	if ($kind === 'parts') {
		$before['network'][] = array('mac' => '00-11-22-33-44-99');
		$after['network']['identityInterfaces'][] = array('pnpDeviceId' => 'PCI\\TEST2', 'permanentAddress' => '00:11:22:33:44:99');
		$after['memory']['modules'] = $before['memory'];
		$after['disks'] = $before['disks'];
	} elseif ($kind === 'repair') {
		$after['memory']['modules'] = array(array('serial' => 'private-c'));
	}
	npcink_cross_version($before, $after, 'identity_evidence_conflict', $kind, false);
	foreach (array($old_id => $before, $new_id => $after) as $id => $hardware) {
		$ref = array('assetId' => $id, 'assetNumber' => 'A' . $id, 'assetUuid' => 'private-' . $id);
		$data['assets'][] = array('id' => $id, 'assetNumber' => $ref['assetNumber'], 'uuid' => $ref['assetUuid'], 'assetType' => 'computer', 'status' => 'active');
		$data['observations'][] = $ref + array('hardware' => $hardware, 'observedAt' => '2026-01-01 00:00:00');
	}
	$claims = array();
	foreach ($calculator->identities(array('asset' => array('hardware' => $after))) as $identity) {
		$claims[] = array('identityType' => $identity['type'], 'identityValue' => $identity['value']);
	}
	$data['identities'][] = $ref + array('identities' => $claims);
	$data['events'][] = $ref + array('eventType' => 'observation_received');
	if ($kind === 'twinB') {
		$data['events'][] = $ref + array('eventType' => 'observation_received');
	}
}
$report = npcink_identity_preflight($data, array('101:102', '103:104', '105:106', '107:108'));
foreach ($report as $index => $row) {
	$signals = $row['signals'];
	npcink_ingest_assert($row['uniqueCandidate'] && $row['newClaimsVerified'] && $row['fallback'] === 'review', 'Only the corresponding legacy asset should require review.');
	npcink_ingest_assert($signals['cpuModel'] === 'same' && $signals['legacyMacCount'] === ($index === 0 ? 2 : 1), 'Normalized CPU and MAC count mismatch.');
	npcink_ingest_assert($signals['memorySerial'] === array('same', 'unknown', 'unknown', 'different')[$index], 'Missing or replaced parts were misclassified.');
	npcink_ingest_assert($row['eventCountDiffers'] === ($index === 2), 'Upload events are not observations.');
}
npcink_ingest_assert($report[0]['signals']['memorySerialCount'] === 2 && $report[0]['signals']['diskSerialCount'] === 1, 'Component overlap missing.');
npcink_ingest_assert(!preg_match('/private-|00:11:|pci-v2-/', json_encode($report)), 'Sensitive identifier leaked.');
$after['processors'][0]['name'] = '12th Gen Intel(R) Core(TM) i5-12345';
npcink_ingest_assert($calculator->compare_hardware($before, $after)['cpuModel'] === 'different', 'Model suffix must not be discarded.');
$data['observations'][0]['assetUuid'] = 'wrong';
try {
	npcink_identity_preflight($data, array('101:102'));
	npcink_ingest_assert(false, 'Invalid ownership must stop preflight.');
} catch (RuntimeException $error) {
	echo "Offline identity preflight checks passed.\n";
}
