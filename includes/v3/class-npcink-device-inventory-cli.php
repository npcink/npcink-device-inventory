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
	 */
	public static function hardware($args, $options)
	{
		self::run('hardware', $options, $args[0] ?? null);
	}

	/**
	 * Compare registered v2 claims with the latest observation, without raw identifiers.
	 *
	 * [<id>]
	 * [--limit=<count>]
	 * [--after=<id>]
	 * [--through=<id>]
	 * [--compare=<other-id>]
	 * [--history]
	 * [--simulate]
	 * [--reviews]
	 * [--review=<reference>]
	 * [--since=<duration>]
	 * [--before=<review-cursor>]
	 */
	public static function identity($args, $options)
	{
		self::run('identity', $options, $args[0] ?? null);
	}

	/**
	 * Read recorded amounts and purchase dates for all non-archived assets.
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
			$data = Npcink_Device_Inventory_Query::read($view, $options, $id, $now);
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
}
