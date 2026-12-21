import assert from "node:assert/strict";
import { build } from "esbuild";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const directory = await mkdtemp(path.join(tmpdir(), "npcink-analysis-pagination-"));
try {
  const output = path.join(directory, "analysis.mjs");
  await build({
    entryPoints: ["src/services/analysis.ts"], outfile: output, bundle: true, platform: "node", format: "esm",
    plugins: [{ name: "comparison-api-fixture", setup(builder) {
      builder.onResolve({ filter: /^\.\/v3$/ }, () => ({ path: "comparison-api", namespace: "fixture" }));
      builder.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({ contents: "export const getComparisonObservations = (...args) => globalThis.npcinkComparisonPage(...args);" }));
    } }],
  });
  const { fetchComparisonObservations, fetchAssetComparison } = await import(pathToFileURL(output).href);
  const controller = new AbortController();
  const calls = [];
  const sample = (assetId) => ({ assetId, changes: [], observations: [], compared: [] });
  const pages = [
    { data: [sample(10), sample(25)], pagination: { nextAfterAssetId: 25, throughAssetId: 100 } },
    { data: [sample(90)], pagination: { nextAfterAssetId: null, throughAssetId: 100 } },
  ];
  globalThis.npcinkComparisonPage = async (...args) => { calls.push(args); return pages.shift(); };
  assert.deepEqual(await fetchComparisonObservations(controller.signal), [sample(10), sample(25), sample(90)]);
  assert.deepEqual(calls, [[0, 0, controller.signal], [25, 100, controller.signal]]);
  globalThis.npcinkComparisonPage = async () => ({ data: [{ hardware: {} }], pagination: { nextAfterAssetId: null, throughAssetId: 1 } });
  await assert.rejects(fetchComparisonObservations(), /硬件变化响应无效/);
  globalThis.npcinkComparisonPage = async (after, upper) => {
    assert.deepEqual([after, upper], [0, 1]);
    return { data: [sample(1)], pagination: { nextAfterAssetId: null, throughAssetId: 1 } };
  };
  assert.deepEqual(await fetchAssetComparison(1), sample(1));
  for (const data of [[sample(2)], [], [sample(1), sample(1)]]) {
    globalThis.npcinkComparisonPage = async () => ({ data, pagination: { nextAfterAssetId: null, throughAssetId: 1 } });
    await assert.rejects(fetchAssetComparison(1), /硬件变化响应无效/);
    if (data.length) await assert.rejects(fetchComparisonObservations(), /硬件变化响应无效/);
  }
  for (const next of [0, -1, 101, 1.5, NaN]) {
    globalThis.npcinkComparisonPage = async () => ({ data: [], pagination: { nextAfterAssetId: next, throughAssetId: 100 } });
    await assert.rejects(fetchComparisonObservations(), /分页游标无效/);
  }
  for (const upper of [101, 99, NaN, -1]) {
    globalThis.npcinkComparisonPage = async (after) => ({ data: after ? [] : [sample(25)], pagination: {
      nextAfterAssetId: after ? null : 25, throughAssetId: after ? upper : 100,
    } });
    await assert.rejects(fetchComparisonObservations(), /分页游标无效/);
  }
  globalThis.npcinkComparisonPage = async () => { throw new DOMException("Cancelled", "AbortError"); };
  await assert.rejects(fetchComparisonObservations(controller.signal), { name: "AbortError" });
  await build({
    entryPoints: ["src/pages/shared/assets.tsx"], outfile: output, bundle: true, platform: "node", format: "esm",
    define: { window: "{}" },
    plugins: [{ name: "assets-api-fixture", setup(builder) {
      builder.onResolve({ filter: /^@\/services\/v3$/ }, () => ({ path: "assets-api", namespace: "fixture" }));
      builder.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({ contents: "export const getAssets = (...args) => globalThis.npcinkAssetPage(...args);" }));
    } }],
  });
  const { AssetBatchLimitError, fetchAllAssets } = await import(`${pathToFileURL(output).href}?assets`);
  const assetCalls = [];
  const records = Array.from({ length: 21 }, (_, i) => ({ uuid: `asset-${i}` }));
  const assetPage = (page) => ({
    data: records.slice((page - 1) * 20, page * 20),
    pagination: { page, pageSize: 20, totalItems: 21, totalPages: 2 },
  });
  globalThis.npcinkAssetPage = async (params, signal) => {
    assetCalls.push({ params, signal });
    return assetPage(params.page);
  };
  assert.deepEqual(await fetchAllAssets({ includeHardware: true }, { signal: controller.signal }), records);
  assert.deepEqual(assetCalls.map(({ params, signal }) => [params.page, params.pageSize, signal]), [[1, 20, controller.signal], [2, 20, controller.signal]]);
  for (const corrupt of [
    (r) => { r.data = []; }, (r) => { r.data = [records[0]]; },
    (r) => { r.pagination.page = 1; }, (r) => { r.pagination.pageSize = 10; },
    (r) => { r.pagination.totalItems = 22; r.data.push({ uuid: "extra" }); },
  ]) {
    globalThis.npcinkAssetPage = async ({ page }) => {
      const response = assetPage(page);
      if (page === 2) corrupt(response);
      return response;
    };
    await assert.rejects(fetchAllAssets({ includeHardware: true }), /分页响应无效|重复/);
  }
  assetCalls.length = 0;
  globalThis.npcinkAssetPage = async (params) => {
    assetCalls.push(params);
    return { data: [], pagination: { totalItems: 501, totalPages: 26 } };
  };
  await assert.rejects(fetchAllAssets({ includeHardware: true }), AssetBatchLimitError);
  assert.equal(assetCalls.length, 1, "Oversize hardware result must not fetch subsequent pages");
  globalThis.npcinkAssetPage = async (params) => {
    assert.equal(params.pageSize, 100);
    assert.equal(params.includeHardware, false);
    return { data: [], pagination: { totalItems: 2001, totalPages: 21 } };
  };
  await assert.rejects(fetchAllAssets({ includeHardware: false }, { maxAssets: 2000 }), AssetBatchLimitError);
  globalThis.npcinkAssetPage = async () => ({ data: [], pagination: { page: 1, pageSize: 100, totalItems: 0, totalPages: 0 } });
  assert.deepEqual(await fetchAllAssets(), []);
  for (const response of [
    { data: [], pagination: { totalItems: 1, totalPages: NaN } },
    { data: null, pagination: { page: 1, pageSize: 100, totalItems: 0, totalPages: 0 } },
    { data: Array(21).fill({ id: 1 }), pagination: { totalItems: 21, totalPages: 2 } },
  ]) {
    globalThis.npcinkAssetPage = async () => response;
    await assert.rejects(fetchAllAssets({ includeHardware: true }), /分页响应无效/);
  }
  console.log("Asset pagination: projection, cancellation signal, page sizes and hard limits passed.");
  console.log("Analysis cursor pagination, empty pages, invalid cursors and cancellation passed.");
} finally {
  delete globalThis.npcinkComparisonPage;
  delete globalThis.npcinkAssetPage;
  await rm(directory, { recursive: true, force: true });
}
