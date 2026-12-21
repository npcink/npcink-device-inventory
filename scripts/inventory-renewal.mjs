// Run on a trusted operator machine, never a WordPress HTTP endpoint.
import { execFileSync } from 'node:child_process';
import { deepStrictEqual, ok } from 'node:assert/strict';
import { renewal } from '../vite-admin/src/pages/shared/planning.ts';

const args = process.argv.slice(2);
if (!args.some(arg => arg.startsWith('--user=')) || args.some(arg => !/^--(user|url|path)=.+$/.test(arg))) {
  console.error('Usage: node scripts/inventory-renewal.mjs --user=admin [--path=/path/to/wp] [--url=https://site]');
  process.exit(2);
}

try {
  const items = [];
  let after = 0, pages = 0, computers = 0, baseline;
  do {
    const cursor = after ? [`--after=${after}`, `--through=${baseline.through}`] : [];
    const page = JSON.parse(execFileSync('wp', ['npcink', 'inventory', 'hardware', '--planning', ...args, ...cursor],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 4 * 1024 * 1024 }));
    const { siteId, timezone, generatedAt, calculationInputs: settings, pagination, items: rows } = page;
    const { throughAssetId: through, nextAfterAssetId: next } = pagination;
    const date = generatedAt.slice(0, 10);
    ok(page.schemaVersion === 1 && page.view === 'planning' && page.scope === 'nonArchivedComputers');
    ok(Number.isSafeInteger(siteId) && timezone && Number.isFinite(Date.parse(generatedAt)));
    ok(Number.isSafeInteger(through) && through >= 0 && Array.isArray(rows) && rows.length <= 25);
    for (const key of ['depreciationPeriodMonths', 'defaultResidualRate', 'renewalAgeYears', 'renewalMinMemoryGb', 'renewalMinDiskGb', 'renewalMaxResidualRate']) ok(Number.isFinite(settings[key]));
    const context = { siteId, timezone, date, through, settings };
    baseline ??= context;
    deepStrictEqual(context, baseline);
    pages++;
    for (const row of rows) {
      ok(Number.isSafeInteger(row.assetId) && row.assetId > after && row.assetId <= through);
      ok(row.assetType === 'computer' && row.status && row.status !== 'deleted');
      ok([row.purchasePrice, row.recordedFinancialResidualValue].every(Number.isFinite));
      ok([row.memoryBytes, row.diskBytes].every(n => n === null || Number.isFinite(n)));
      after = row.assetId;
      computers++;
      const { reasons, residual } = renewal(row, settings, date);
      if (reasons.length) {
        const { assetId, assetNumber, department, status, purchasePrice, hardwareSource } = row;
        items.push({ assetId, assetNumber, department, status, purchasePrice, hardwareSource, residual, reasons });
      }
    }
    if (next === null) break;
    ok(rows.length === 25 && next === after && after < through);
  } while (true);
  items.sort((a, b) => b.reasons.length - a.reasons.length || a.assetId - b.assetId);
  console.log(JSON.stringify({ schemaVersion: 1, view: 'renewal', ...baseline, pages, computers, items }));
} catch {
  console.error('更新候选读取失败或分页期间站点、日期、规则发生变化；未输出部分清单。');
  process.exitCode = 1;
}
