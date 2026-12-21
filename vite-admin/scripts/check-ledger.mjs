import assert from "node:assert/strict";
import { build } from "esbuild";
import { createRequire } from "node:module";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const directory = await mkdtemp(path.join(tmpdir(), "npcink-ledger-"));
try {
  await build({
    entryPoints: ["src/pages/shared/inventoryTime.ts", "src/pages/shared/tabular.tsx"],
    outdir: directory, outExtension: { ".js": ".cjs" }, bundle: true, platform: "node", format: "cjs",
    // Use the same ExcelJS browser entry as Vite, not the Node/S3 reader.
    mainFields: ["browser", "module", "main"],
    define: { window: "{}" },
  });
  const require = createRequire(import.meta.url);
  const { formatInventoryTime, inventoryDay } = require(path.join(directory, "inventoryTime.cjs"));
  const { exportAssetWorkbook, assetExportName, buildImportPreviewRows, DEFAULT_ASSET_EXPORT_FIELD_KEYS } = require(path.join(directory, "tabular.cjs"));
  const midnight = new Date("2026-12-01T16:01:00Z");
  assert.equal(inventoryDay(midnight, "Asia/Shanghai"), "2026-12-02");
  assert.equal(inventoryDay(midnight, "-08:00"), "2026-12-01");
  assert.equal(inventoryDay(midnight, "+08:00"), "2026-12-02");
  assert.equal(formatInventoryTime("2026-12-01", "Asia/Shanghai"), "2026-12-01");
  assert.match(formatInventoryTime("2026-12-03T04:01:41+00:00", "Asia/Shanghai", { labelUnzoned: true }), /12:01:41$/);
  assert.match(formatInventoryTime("2026-12-03T04:01:41Z", "+05:30"), /09:31:41$/);
  // WordPress-local backup restore and database-default records cannot be distinguished by their wall time.
  for (const siteZone of ["Asia/Shanghai", "America/Havana", "+00:00"]) {
    assert.equal(formatInventoryTime("2026-12-03 04:01:41", siteZone, { labelUnzoned: true }), "2026-12-03 04:01:41（原记录时间）");
  }
  assert.equal(formatInventoryTime("2026-12-03 04:01:41", "Asia/Shanghai"), "2026-12-03 04:01:41");
  const rows = buildImportPreviewRows([
    { assetNumber: "QA-1", name: "电脑", status: "active" },
    { assetNumber: "QA-2", name: "键盘", status: "在用" },
    { assetNumber: "QA-3", name: "音箱", status: "in_use" },
    { assetNumber: "QA-4", status: "active" },
  ], [], "upsert-by-number", ["basic"]);
  assert.deepEqual(rows.map(({ action }) => action), ["create", "create", "invalid", "invalid"]);
  assert.equal(rows[1].input.status, "active");
  assert.match(rows[2].errors[0], /在用 \(active\)/);
  assert.match(rows[3].errors[0], /名称必填/);
  assert(DEFAULT_ASSET_EXPORT_FIELD_KEYS.includes("name"));
  assert.equal(assetExportName([{ assetType: "custom" }]), "自定义设备台账");
  assert.equal(assetExportName([{ assetType: "computer" }]), "电脑设备台账");
  assert.equal(assetExportName([{ assetType: "custom" }, { assetType: "computer" }]), "资产台账");
  let download;
  globalThis.document = { createElement: () => ({ click() { download = fetch(this.href); } }) };
  await exportAssetWorkbook([{ name: "测试电脑", assetType: "computer", status: "active" }], ["name"]);
  const workbook = new (require("exceljs").Workbook)();
  await workbook.xlsx.load(await (await download).arrayBuffer());
  assert.equal(workbook.getWorksheet("电脑设备台账").getCell("A2").value, "测试电脑");
  console.log("Asset ledger: date-only, site time, CSV preflight and export defaults passed.");
} finally {
  delete globalThis.document;
  await rm(directory, { recursive: true, force: true });
}
