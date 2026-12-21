<?php

if (!defined('ABSPATH')) {
	exit;
}

class Npcink_Device_Inventory_Cli
{
	/** Print coverage and 30 site-calendar days of observation counts. */
	public static function overview()
	{
		self::run('overview');
	}

	/**
	 * List computer observation ages. Attention means missing or over 30 whole days.
	 *
	 * [--limit=<count>]
	 * [--after=<id>]
	 * [--through=<id>]
	 */
	public static function collection($args, $options)
	{
		self::run('collection', $options);
	}

	/**
	 * Inspect one non-archived computer by numeric asset ID.
	 *
	 * <id>
	 */
	public static function asset($args)
	{
		self::run('asset', array(), $args[0]);
	}

	/**
	 * Show missing fields per computer, not a score.
	 *
	 * [--limit=<count>]
	 * [--after=<id>]
	 * [--through=<id>]
	 */
	public static function quality($args, $options)
	{
		self::run('quality', $options);
	}

	/**
	 * Compare the two latest observations per computer or for a single ID.
	 *
	 * [<id>]
	 * [--limit=<count>]
	 * [--after=<id>]
	 * [--through=<id>]
	 */
	public static function changes($args, $options)
	{
		self::run('changes', $options, $args[0] ?? null);
	}

	/**
	 * Inspect computers and physical disk records (capacities in bytes).
	 *
	 * [<id>]
	 * [--limit=<count>]
	 * [--after=<id>]
	 * [--through=<id>]
	 * [--planning]
	 */
	public static function hardware($args, $options)
	{
		$view = !empty($options['planning']) ? 'planning' : 'hardware';
		unset($options['planning']);
		self::run($view, $options, $args[0] ?? null);
	}

	/**
	 * Compare registered v2 claims with the latest observation, without raw identifiers.
	 *
	 * [<id>]
	 * [--limit=<count>]
	 * [--after=<id>]
	 * [--through=<id>]
	 */
	public static function identity($args, $options)
	{
		self::run('identity', $options, $args[0] ?? null);
	}

	/**
	 * Read recorded amounts and calculation inputs for all non-archived assets.
	 *
	 * [<id>]
	 * [--limit=<count>]
	 * [--after=<id>]
	 * [--through=<id>]
	 */
	public static function value($args, $options)
	{
		self::run('value', $options, $args[0] ?? null);
	}

	private static function positive($value)
	{
		if (!preg_match('/^[1-9][0-9]*$/D', (string) $value) || (string) intval($value) !== (string) $value) {
			throw new InvalidArgumentException('Expected a positive integer.');
		}
		return intval($value);
	}

	private static function run($view, $options = array(), $id = null)
	{
		if (!class_exists('WP_CLI')) {
			return;
		}
		if (!current_user_can('manage_options')) {
			WP_CLI::error('Specify a site administrator with --user.');
		}
		$now = new DateTimeImmutable('now', wp_timezone());
		try {
			$data = self::read($view, $options, $id, $now);
		} catch (InvalidArgumentException $error) {
			WP_CLI::error($error->getMessage());
			return;
		} catch (UnexpectedValueException $error) {
			WP_CLI::error('Invalid inventory record.');
			return;
		}
		if ($data === null) {
			WP_CLI::error('Inventory query failed.');
		}
		$json = wp_json_encode(array(
			'schemaVersion' => 1, 'siteId' => get_current_blog_id(),
			'generatedAt' => $now->format(DATE_ATOM), 'timezone' => $now->getTimezone()->getName(),
		) + $data, JSON_UNESCAPED_UNICODE);
		if ($json === false) {
			WP_CLI::error('Inventory encoding failed.');
		}
		WP_CLI::line($json);
	}

	private static function read($view, $options, $id, $now)
	{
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
		} elseif ($view === 'planning') {
			$items = array_map(array($facts, 'planning'), $page['items']);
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
		if ($view === 'value' || $view === 'planning') {
			$options = Npcink_Device_Inventory_V3_Tables::read_options();
			if ($view === 'value') {
				$data['scope'] = 'nonArchivedAssets';
			}
			$data['calculationInputs'] = array(
				'depreciationPeriodMonths' => intval($options['depreciation_period_months']),
				'defaultResidualRate' => floatval($options['default_residual_rate']),
			);
		}
		if ($view === 'planning') {
			$data['calculationInputs'] += array(
				'renewalAgeYears' => intval($options['renewal_age_years']),
				'renewalMinMemoryGb' => intval($options['renewal_min_memory_gb']),
				'renewalMinDiskGb' => intval($options['renewal_min_disk_gb']),
				'renewalMaxResidualRate' => floatval($options['renewal_max_residual_rate']),
			);
		}
		return $data;
	}
}
