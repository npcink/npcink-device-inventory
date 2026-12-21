# Asset Data Model

## Status

Accepted direction for new development.

This model is the current runtime contract. Historical exports require offline
conversion before import; the runtime contains no legacy importer or identity
transition path. See [ADR-017](decisions/ADR-017-remove-historical-compatibility.md).

## Core Concepts

- Asset: the managed item, such as a computer, monitor, peripheral, account, or
  custom business device.
- Identity: a stable signal used to decide whether incoming data belongs to the
  same asset.
- Observation: a collected or imported snapshot of facts about an asset.
- Event: a human or system action that changed, explained, imported, or observed
  asset state.

## Tables

### `npcink_assets`

Canonical asset row.

Important fields:

- `uuid`: public asset identifier.
- `asset_type`: closed top-level family: `computer` or `custom`.
- `asset_number`: human-facing asset number, unique across all assets, including
  archived rows. Creating or updating an asset with a number owned by another
  row returns `409 duplicate_number`; archiving alone does not release it.
- `name`, `owner_name`, `department`, `status`, `category`: normal list and
  filter fields.
- `purchase_price`: original purchase cost.
- `residual_value`: canonical storage for second-hand market value. REST and
  backup consumers use `secondHandMarketValue`. Direct asset writes reject the
  old `residualValue` alias; backup restore ignores it when the canonical field
  is present, as in exports produced by 3.2.3.
- `financial_residual_value`: recorded carrying amount or legacy automatic value.
  See the mode and zero handling below; do not infer a current valuation.
- `metadata_json`: JSON-encoded asset-type-specific fields that do not justify
  new columns. Stored as `LONGTEXT` for broad MySQL/MariaDB compatibility.

### `npcink_asset_identities`

Identity claims for matching uploads and imports to assets.

Current automatic identity types are defined in
[`identity-contract.md`](identity-contract.md):

- `system_uuid_v2` (valid SMBIOS/system UUID)
- `baseboard_serial_v2` (manufacturer, model, and valid baseboard serial)
- `pci_permanent_mac_v2` (permanent address of a physical, non-virtual PCI
  adapter, guarded by baseboard and CPU model facts)

One upload may claim multiple v2 signals. The server recomputes every claim
from the observation facts; client-provided hashes have no authority. If the
signals resolve to different assets, ingestion fails with 409 instead of
guessing or merging. Only these three v2 types are accepted for identity writes
and backup writes. Restore counts and skips the two obsolete v1 types with a
warning, preserving current data from 3.2.3 exports. Historical v1 identity lookup
and algorithms have been removed.

`identity_type + identity_value` is globally unique so one physical identity
cannot silently point to two different assets.

### `npcink_asset_observations`

Collected snapshots. The current asset row should stay small and searchable;
large hardware data belongs here.

Typical sources:

- `uploader`
- `admin_import`
- `manual_entry`

`summary_json` keeps normalized display summaries, `hardware_json` keeps
structured hardware detail, and `raw_json` preserves source payloads for
debugging. These JSON-encoded fields are stored as `LONGTEXT` for broad
MySQL/MariaDB compatibility.

Current uploader hardware observations may contain CPU, memory modules,
physical disks, network interfaces and route configuration, graphics
controllers, displays, battery health, mainboard, BIOS and system information.
Physical disks and mounted filesystems are separate concepts: physical disk
inventory belongs in `hardware_json.disks`, while volumes and mount points stay
in `raw_json.filesystems`. Replaceable parts and peripherals are observation
facts only and never participate in unique device identity.

### `npcink_asset_events`

Unified timeline and audit log.

This table replaces the conceptual split between manual and automatic change
records. Use:

- `event_source`: `manual`, `system`, `upload`, `import`.
- `event_type`: `created`, `updated`, `field_changed`, `observation_received`,
  `merged`, `deleted`, or a narrower product event.
- `field_name`, `old_value`, `new_value`: field-level change data when relevant.
- `message`: human-readable note.
- `payload_json`: JSON-encoded structured event-specific detail, stored as
  `LONGTEXT` for broad MySQL/MariaDB compatibility.

### `npcink_identity_reviews` (development version)

Separate from the four inventory tables. Redacted conflict evidence is queryable
for seven days. Eligible uploads can also be staged encrypted for up to 24 hours
for administrator confirmation. Expiry blocks use even if cleanup is delayed.
Plugin JSON backups exclude this table; database backups may contain it.
See [ADR-020](decisions/ADR-020-identity-reviews.md) and
[ADR-021](decisions/ADR-021-reviewed-observation.md).

## Extension Rule

Do not add a new asset category by creating another asset table or extending
`asset_type`. Use `category` on a `custom` asset, plus observations and events
where needed.

Old data should be converted into this model before import.

## Recorded carrying amounts

The ledger no longer calculates depreciation or recommends replacements.
Keep `financial_residual_value` in the database, REST and JSON backups. Manual
amounts (including zero), legacy positive entries without a mode and retired
zero are displayed. Old automatic estimates are preserved but not reported as
recorded amounts. Unknown amounts stay blank in tabular exports. Changing a
purchase date or price never recalculates the stored amount. Legacy depreciation
and renewal thresholds are ignored, not erased from existing site options.

Fields absent from a form submission preserve their purchase metadata; present
empty fields intentionally clear it. Form editors take the canonical asset name
and purchase price from the asset row, rather than an older duplicate in purchase
metadata. Cards and details follow the same authority: `name` and `purchasePrice`
come from the asset row, never from `metadata.purchase.title` or `.total`.
New entries, edits, and spreadsheet imports no longer write those duplicate keys.
Existing duplicates remain untouched for historical fidelity; independent purchase
facts (quantity, date, order, platform, shop, purchaser, link, payment method) and
unrelated extension fields remain supported.

When an asset has the `retired` status, its historical `purchase_price` remains
unchanged while `residual_value` and `financial_residual_value` are both forced
to zero. This invariant applies to individual edits, batch edits, spreadsheet
imports, and backup restores. Historical normalization migrations are no longer
replayed; historical data must be reviewed offline before adopting this baseline.
Archiving an asset with the `deleted` status does not change any of these values.
