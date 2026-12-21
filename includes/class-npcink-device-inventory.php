<?php

/**
 * The file that defines the core plugin class
 *
 * A class definition that includes attributes and functions used by the admin area.
 *
 * @link       https://www.npc.ink
 * @since      1.0.0
 *
 * @package    Npcink_Device_Inventory
 * @subpackage Npcink_Device_Inventory/includes
 */

/**
 * The core plugin class.
 *
 * This is used to define internationalization and admin-specific hooks.
 *
 * Also maintains the unique identifier of this plugin as well as the current
 * version of the plugin.
 *
 * @since      1.0.0
 * @package    Npcink_Device_Inventory
 * @subpackage Npcink_Device_Inventory/includes
 * @author     Npcink (https://www.npc.ink)
 */
class Npcink_Device_Inventory
{

	/**
	 * The loader that's responsible for maintaining and registering all hooks that power
	 * the plugin.
	 *
	 * @since    1.0.0
	 * @access   protected
	 * @var      Npcink_Device_Inventory_Loader    $loader    Maintains and registers all hooks for the plugin.
	 */
	protected $loader;

	/**
	 * The unique identifier of this plugin.
	 *
	 * @since    1.0.0
	 * @access   protected
	 * @var      string    $plugin_name    The string used to uniquely identify this plugin.
	 */
	protected $plugin_name;

	/**
	 * The current version of the plugin.
	 *
	 * @since    1.0.0
	 * @access   protected
	 * @var      string    $version    The current version of the plugin.
	 */
	protected $version;

	private $schema_upgrade_failed = false;

	/**
	 * Define the core functionality of the plugin.
	 *
	 * Set the plugin name and the plugin version that can be used throughout the plugin.
	 * Load the dependencies, define the locale, and set the hooks for the admin area and
	 * the admin area.
	 *
	 * @since    1.0.0
	 */
	public function __construct()
	{
		$this->version = NPCINK_DEVICE_INVENTORY_VERSION;
		$this->plugin_name = 'npcink-device-inventory';

		$this->load_dependencies();
		$this->define_admin_hooks();
	}

	/**
	 * Load the required dependencies for this plugin.
	 *
	 * Include the following files that make up the plugin:
	 *
	 * - Npcink_Device_Inventory_Loader. Orchestrates the hooks of the plugin.
	 * - Npcink_Device_Inventory_Admin. Defines all hooks for the admin area.
	 *
	 * Create an instance of the loader which will be used to register the hooks
	 * with WordPress.
	 *
	 * @since    1.0.0
	 * @access   private
	 */
	private function load_dependencies()
	{

		/**
		 * The class responsible for orchestrating the actions and filters of the
		 * core plugin.
		 */
		require_once plugin_dir_path(dirname(__FILE__)) . 'includes/class-npcink-device-inventory-loader.php';

		/**
		 * The class responsible for defining all actions that occur in the admin area.
		 */
		require_once plugin_dir_path(dirname(__FILE__)) . 'admin/class-npcink-device-inventory-admin.php';

		$this->loader = new Npcink_Device_Inventory_Loader();
	}

	/**
	 * Register all of the hooks related to the admin area functionality
	 * of the plugin.
	 *
	 * @since    1.0.0
	 * @access   private
	 */
	private function define_admin_hooks()
	{

		$plugin_admin = new Npcink_Device_Inventory_Admin($this->get_plugin_name(), $this->get_version());

		$this->loader->add_action('admin_init', $this, 'maybe_upgrade');
		$this->loader->add_action('admin_notices', $this, 'schema_upgrade_notice');
		$this->loader->add_action('network_admin_notices', $this, 'schema_upgrade_notice');
		$this->loader->add_action('init', $this, 'ensure_observation_cleanup_schedule');
		$this->loader->add_action('npcink_device_inventory_cleanup_observations', $this, 'cleanup_observations');
	}

	public function ensure_observation_cleanup_schedule()
	{
		if (!wp_next_scheduled('npcink_device_inventory_cleanup_observations')) {
			wp_schedule_event(time() + HOUR_IN_SECONDS, 'daily', 'npcink_device_inventory_cleanup_observations');
		}
	}

	public function cleanup_observations()
	{
		require_once plugin_dir_path(dirname(__FILE__)) . 'includes/v3/class-npcink-device-inventory-v3-tables.php';
		$options = Npcink_Device_Inventory_V3_Tables::options();
		require_once __DIR__ . '/v3/repositories/class-npcink-device-inventory-review-repository.php';
		Npcink_Device_Inventory_Review_Repository::cleanup();
		$days = intval($options['observation_retention_days']);
		if ($days <= 0) {
			return;
		}
		require_once plugin_dir_path(dirname(__FILE__)) . 'includes/v3/class-npcink-device-inventory-v3-sanitizer.php';
		require_once plugin_dir_path(dirname(__FILE__)) . 'includes/v3/repositories/class-npcink-device-inventory-observation-repository.php';
		$repository = new Npcink_Device_Inventory_Observation_Repository();
		$repository->delete_older_than(gmdate('Y-m-d H:i:s', time() - ($days * DAY_IN_SECONDS)));
	}



	/**
	 * Run the loader to execute all of the hooks with WordPress.
	 *
	 * @since    1.0.0
	 */
	public function run()
	{
		$this->loader->run();
	}

	/**
	 * 插件升级时执行数据库与触发器校验
	 */
	public function maybe_upgrade()
	{
		if (!current_user_can('manage_options')) {
			return;
		}

		$schema_revision = get_option('npcink_device_inventory_schema_revision');
		$installed_version = get_option('npcink_device_inventory_plugin_version');
		require_once plugin_dir_path(dirname(__FILE__)) . 'includes/class-npcink-device-inventory-activator.php';
		require_once plugin_dir_path(dirname(__FILE__)) . 'includes/v3/class-npcink-device-inventory-v3-tables.php';
		Npcink_Device_Inventory_V3_Tables::migrate_client_tokens();
		if ($schema_revision === Npcink_Device_Inventory_Activator::SCHEMA_REVISION) {
			if ($installed_version !== $this->version) {
				update_option('npcink_device_inventory_plugin_version', $this->version);
			}
			return;
		}

		$this->schema_upgrade_failed = !Npcink_Device_Inventory_Activator::upgrade_schema($schema_revision, $this->version);
	}

	public function schema_upgrade_notice()
	{
		if (!$this->schema_upgrade_failed || !current_user_can('manage_options')) {
			return;
		}
		echo '<div class="notice notice-error"><p>' . esc_html__('Device Inventory could not upgrade its database tables. Check the database permissions and error log, then reload this admin page to retry. Do not uninstall the plugin to repair the tables.', 'npcink-device-inventory') . '</p></div>';
	}

	/**
	 * The name of the plugin used to uniquely identify it within the context of
	 * WordPress and to define internationalization functionality.
	 *
	 * @since     1.0.0
	 * @return    string    The name of the plugin.
	 */
	public function get_plugin_name()
	{
		return $this->plugin_name;
	}

	/**
	 * Retrieve the version number of the plugin.
	 *
	 * @since     1.0.0
	 * @return    string    The version number of the plugin.
	 */
	public function get_version()
	{
		return $this->version;
	}
}
