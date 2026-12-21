<?php

if (!defined('ABSPATH')) {
	exit;
}

class Npcink_Device_Inventory_Collection_Service
{
	/**
	 * Build the 30-day collection trend in the site timezone.
	 * $today is a Y-m-d local calendar date; stored observed_at values stay UTC.
	 */
	public static function trends($observations, $today, $timezone)
	{
		$days = 30;
		if (!$timezone instanceof DateTimeZone) {
			$timezone = new DateTimeZone('UTC');
		}
		$utc = new DateTimeZone('UTC');
		$today = is_string($today) ? $today : '';
		$today_date = DateTimeImmutable::createFromFormat('!Y-m-d', $today, $utc);
		if (!$today_date || $today_date->format('Y-m-d') !== $today) {
			$today = (new DateTimeImmutable('now', $timezone))->format('Y-m-d');
			$today_date = new DateTimeImmutable($today, $utc);
		}
		$start = $today_date->modify('-' . ($days - 1) . ' days');
		// Enumerate calendar labels separately so a skipped midnight cannot shift later boundaries.
		$boundaries = array();
		for ($offset = 0; $offset <= $days; $offset++) {
			$label = $start->modify('+' . $offset . ' days')->format('Y-m-d');
			$boundary = new DateTimeImmutable($label . ' 00:00:00', $timezone);
			$boundaries[] = array($label, $boundary->setTimezone($utc)->format('Y-m-d H:i:s'));
		}
		$day_ranges = array();
		for ($offset = 0; $offset < $days; $offset++) {
			$day_ranges[] = array(
				'date' => $boundaries[$offset][0],
				'start_utc' => $boundaries[$offset][1],
				'end_utc' => $boundaries[$offset + 1][1],
			);
		}
		$start_utc = $boundaries[0][1];
		$end_utc = $boundaries[$days][1];
		$counts_by_day = array();

		$rows = $observations->daily_counts_between($start_utc, $end_utc, $day_ranges);
		if ($rows === null) {
			return Npcink_Device_Inventory_V3_Response::error('analysis_query_failed', 'Failed to read collection trends.', 500);
		}
		foreach ($rows as $row) {
			$day = isset($row['day']) ? sanitize_text_field((string) $row['day']) : '';
			if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $day)) {
				$counts_by_day[$day] = intval(isset($row['count']) ? $row['count'] : 0);
			}
		}

		$collection = array();
		foreach ($day_ranges as $range) {
			$day = $range['date'];
			$collection[] = array(
				'date' => $day,
				'count' => isset($counts_by_day[$day]) ? $counts_by_day[$day] : 0,
			);
		}

		return array(
			'days' => $days,
			'startDate' => $start->format('Y-m-d'),
			'endDate' => $today,
			'collection' => $collection,
		);
	}
}
