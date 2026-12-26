<?php

if (!defined('ABSPATH')) {
	exit;
}

final class Npcink_Device_Inventory_Query
{
	public const VIEWS = array('overview', 'collection', 'asset', 'quality', 'changes', 'hardware', 'identity', 'value');

	private static function positive($value)
	{
		if (!preg_match('/^[1-9][0-9]*$/D', (string) $value) || (string) intval($value) !== (string) $value) {
			throw new InvalidArgumentException('Expected a positive integer.');
		}
		return intval($value);
	}

	public static function read($view, $options, $id, $now)
	{
		if (!in_array($view, self::VIEWS, true)
			|| ($view === 'asset' && $id === null) || ($view === 'overview' && $options)
			|| ($id !== null && in_array($view, array('overview', 'collection', 'quality'), true))
			|| ($view !== 'identity' && array_diff(array_keys($options), array('limit', 'after', 'through')))) {
			throw new InvalidArgumentException('Invalid inventory view or parameters.');
		}
		$assets = new Npcink_Device_Inventory_Asset_Repository();
		$observations = new Npcink_Device_Inventory_Observation_Repository();
		if ($view === 'overview') {
			$coverage = $assets->computer_coverage();
			if ($coverage === null) {
				return null;
			}
			$trends = Npcink_Device_Inventory_Collection_Service::trends($observations, $now->format('Y-m-d'), $now->getTimezone());
			return is_wp_error($trends) ? null : array('nonArchivedComputers' => $coverage, 'nonArchivedAssetObservations' => $trends);
		}
		$compare = null;
		$history = false;
		$simulate = false;
		if ($view === 'identity') {
			if (isset($options['review']) || isset($options['reviews']) || isset($options['since']) || isset($options['before'])) {
				if ($id !== null || isset($options['reviews']) === isset($options['review'])) {
					throw new InvalidArgumentException('Use --reviews or --review=REV-XXXXXXXXXXXX without an asset ID.');
				}
				$reviews = new Npcink_Device_Inventory_Review_Repository();
				if (isset($options['review'])) {
					$reference = strtoupper((string) $options['review']);
					if (count($options) !== 1 || !preg_match('/^REV-[A-F0-9]{12}$/D', $reference)) {
						throw new InvalidArgumentException('Expected only --review=REV-XXXXXXXXXXXX.');
					}
					return $reviews->read($reference, 0, PHP_INT_MAX, 1);
				}
				$limit = self::positive($options['limit'] ?? 25);
				$before = self::positive($options['before'] ?? PHP_INT_MAX);
				if ($limit > 25 || array_diff(array_keys($options), array('reviews', 'since', 'before', 'limit'))
					|| !preg_match('/^([1-9][0-9]{0,3})([mhd])$/D', $options['since'] ?? '7d', $match)) {
					throw new InvalidArgumentException('Use --reviews [--since=1h] [--before=ID] [--limit=1..25].');
				}
				$seconds = intval($match[1]) * array('m' => 60, 'h' => 3600, 'd' => 86400)[$match[2]];
				if ($seconds > Npcink_Device_Inventory_Review_Repository::TTL) {
					throw new InvalidArgumentException('Reviews expire after seven days.');
				}
				return $reviews->read('', $now->getTimestamp() - $seconds, $before, $limit);
			}
			$compare = isset($options['compare']) ? self::positive($options['compare']) : null;
			$history = !empty($options['history']);
			$simulate = !empty($options['simulate']);
			unset($options['compare'], $options['history'], $options['simulate']);
			if (($compare && ($id === null || $compare === self::positive($id) || $history || $simulate))
				|| ($history && ($id === null || $simulate))) {
				throw new InvalidArgumentException('Use one mode: ID --compare=OTHER_ID, ID --history or --simulate.');
			}
		}
		if ($id !== null) {
			if ($options) {
				throw new InvalidArgumentException('Do not combine a single asset ID and pagination.');
			}
			$through = self::positive($id);
			$after = $through - 1;
			$limit = 1;
		} else {
			$limit = self::positive($options['limit'] ?? 25);
			$after = isset($options['after']) ? self::positive($options['after']) : 0;
			$through = isset($options['through']) ? self::positive($options['through']) : 0;
			if ($limit > 25 || (($after || $through) && (!$after || $after >= $through))) {
				throw new InvalidArgumentException('Use --limit=1..25 and resume with both --after and --through.');
			}
		}
		$page = $view === 'changes' ? $observations->comparison_page($after, $through, $limit)
			: $assets->inventory_page($after, $through, $limit, $view);
		if ($page === null) {
			return null;
		}
		$facts = Npcink_Device_Inventory_Facts::class;
		if ($view === 'changes') {
			$items = $facts::changes($page);
		} elseif ($view === 'identity') {
			$items = $facts::identities($page['items'], new Npcink_Device_Inventory_Identity_Repository());
			if ($items === null) {
				return null;
			}
			if ($compare || $history) {
				$other = $compare
					? $assets->inventory_page($compare - 1, $compare, 1, 'identity')
					: $observations->comparison_page($after, $through, 1);
				if ($other === null) {
					return null;
				}
				if ($compare && !$other['items']) {
					throw new InvalidArgumentException('Comparison asset not found.');
				}
				if ($items) {
					$rows = $compare ? array_merge($page['items'], $other['items']) : $other['items'];
					$items[0]['comparison'] = $facts::identity_comparison($rows, $compare);
				}
			} elseif ($simulate && $items) {
				$service = new Npcink_Device_Inventory_Device_Identity_Service();
				$targets = array();
				foreach ($page['items'] as $row) {
					$targets[$row['id']] = json_decode($row['hardware_json'] ?? '[]', true) ?: array();
				}
				$matches = $service->candidates($assets, $targets);
				if ($matches === null) {
					return null;
				}
				foreach ($items as $index => $item) {
					$candidates = $matches[$item['assetId']];
					$items[$index]['otherCandidates'] = $candidates;
					$items[$index]['fallbackEvidence'] = !$candidates ? 'none'
						: (count($candidates) === 1 && $service->corroborated($candidates[0]['comparison']) ? 'corroborated' : 'review');
				}
			}
		} elseif ($view === 'value') {
			$items = array_map(array($facts, 'value'), $page['items']);
		} else {
			$items = array_map(static function ($row) use ($now, $view) {
				return Npcink_Device_Inventory_Facts::computer($row, $now, $view);
			}, $page['items']);
		}
		if ($id !== null && !$items) {
			throw new InvalidArgumentException('No matching non-archived asset in this scope.');
		}
		$data = array('view' => $view, 'scope' => 'nonArchivedComputers', 'items' => $items, 'pagination' => $page['pagination']);
		if ($view === 'value') {
			$data['scope'] = 'nonArchivedAssets';
		}
		return $data;
	}
}
