import type { Asset, InventorySettings } from "@/type/v3";
import { effectiveFinancialResidualValue } from "@/pages/shared/finance";
import { formatMoney } from "@/pages/shared/presentation";
import { formatBytes } from "@/utils/hardwareAudit";
import type { HardwareInventoryKey, HardwareInventoryRow, HardwareQueryItem, HardwareQueryState, HardwareTextMatchMode } from "./analysisTypes";

export const hardwareInventoryGroupKey = (value: string) => value
  .toLowerCase()
  .replace(/[®™]/g, "")
  .replace(/\s+/g, " ")
  .trim();

export const buildHardwareInventoryRows = (assets: Asset[], kind: HardwareInventoryKey): HardwareInventoryRow[] => {
  const groups = new Map<string, { label: string; detail: string; componentCount: number; assets: Map<string, Asset> }>();
  const add = (asset: Asset, label: string, detail = "") => {
    const displayLabel = label.trim();
    if (!displayLabel) return;
    const key = hardwareInventoryGroupKey(displayLabel);
    const current = groups.get(key) || { label: displayLabel, detail, componentCount: 0, assets: new Map<string, Asset>() };
    current.componentCount += 1;
    current.assets.set(asset.uuid, asset);
    if (!current.detail && detail) current.detail = detail;
    groups.set(key, current);
  };

  assets.forEach((asset) => {
    const hw = asset.inventoryHardware!;
    if (kind === "cpu") add(asset, hw.cpu);
    if (kind === "memory" && hw.memoryBytes) add(asset, formatBytes(hw.memoryBytes), "整机总容量");
    if (kind === "baseboard" && hw.boardModel) {
      const { boardManufacturer: maker, boardModel: model } = hw;
      add(asset, model.toLowerCase().includes(maker.toLowerCase()) ? model : `${maker} ${model}`);
    }
    if (kind === "disk") hw.disks.forEach((disk) => {
      const capacity = disk.sizeBytes ? formatBytes(disk.sizeBytes) : "";
      add(asset, disk.model, [disk.media, capacity, disk.interface].filter(Boolean).join(" · "));
    });
  });

  return Array.from(groups, ([key, group]) => {
    const groupedAssets = Array.from(group.assets.values());
    return {
      key,
      label: group.label,
      detail: group.detail,
      componentCount: group.componentCount,
      assetCount: groupedAssets.length,
      percent: assets.length ? (groupedAssets.length / assets.length) * 100 : 0,
      assets: groupedAssets,
    };
  }).sort((a, b) => b.assetCount - a.assetCount || b.componentCount - a.componentCount || a.label.localeCompare(b.label, "zh-CN"));
};

export const normalizeHardwareSearchText = (value: string) => value
  .toLowerCase()
  .replace(/[®™()]/g, " ")
  .replace(/\bnvidia\b|\bgeforce\b|\bintel\b|\bcore\b/g, " ")
  .replace(/\s+/g, " ")
  .trim();

export const hardwareTextMatches = (value: string, terms: string[], mode: HardwareTextMatchMode) => {
  if (!terms.length) return true;
  const normalizedValue = normalizeHardwareSearchText(value);
  return terms.some((term) => {
    const normalizedTerm = normalizeHardwareSearchText(term);
    return normalizedTerm && (mode === "exact" ? normalizedValue === normalizedTerm : normalizedValue.includes(normalizedTerm));
  });
};

export const buildHardwareQueryItems = (assets: Asset[]): HardwareQueryItem[] => assets.map((asset) => {
  const hw = asset.inventoryHardware!;
  return { asset, cpu: hw.cpu, graphics: hw.graphics,
    memoryGb: (hw.memoryBytes ?? 0) / (1024 ** 3), diskGb: (hw.diskBytes ?? 0) / (1024 ** 3) };
});

export const filterHardwareQueryItems = (items: HardwareQueryItem[], query: HardwareQueryState) => items.filter((item) => {
  if (query.departments.length && !query.departments.includes(item.asset.department || "未填写")) return false;
  if (query.statuses.length && !query.statuses.includes(item.asset.status)) return false;
  if (query.ownerMode === "assigned" && !item.asset.ownerName.trim()) return false;
  if (query.ownerMode === "unassigned" && item.asset.ownerName.trim()) return false;
  if (query.ownerKeyword.trim() && !item.asset.ownerName.toLowerCase().includes(query.ownerKeyword.trim().toLowerCase())) return false;
  if (!hardwareTextMatches(item.graphics, query.graphicsTerms, query.graphicsMode)) return false;
  if (!hardwareTextMatches(item.cpu, query.cpuTerms, query.cpuMode)) return false;
  if (query.minMemoryGb && item.memoryGb < query.minMemoryGb * 0.92) return false;
  if (query.minDiskGb && item.diskGb < query.minDiskGb * 0.92) return false;
  return true;
});

export const assetValueSummary = (assets: Asset[], settings?: InventorySettings) => {
  let totalPurchase = 0;
  let totalResidual = 0;
  let knownDepreciation = 0;
  let knownResidualCount = 0;
  let depreciationCount = 0;
  const departments = new Map<string, { count: number; value: number }>();
  assets.forEach((asset) => {
    const purchase = Math.max(0, asset.purchasePrice);
    totalPurchase += purchase;
    const residual = effectiveFinancialResidualValue(asset, settings);
    if (residual === null) return;
    knownResidualCount++;
    totalResidual += residual;
    if (purchase > 0) {
      knownDepreciation += Math.max(0, purchase - residual);
      depreciationCount++;
    }
    const label = asset.department.trim() || "未填写";
    const current = departments.get(label) || { count: 0, value: 0 };
    departments.set(label, { count: current.count + 1, value: current.value + residual });
  });
  return {
    totalPurchase,
    totalResidual: knownResidualCount ? totalResidual : null,
    knownDepreciation: depreciationCount ? knownDepreciation : null,
    unknownResidualCount: assets.length - knownResidualCount,
    departmentRows: Array.from(departments, ([label, value]) => ({
      label, value: value.value, meta: `${formatMoney(value.value)} · ${value.count} 条`,
    })).sort((a, b) => b.value - a.value || a.label.localeCompare(b.label, "zh-CN")),
  };
};
