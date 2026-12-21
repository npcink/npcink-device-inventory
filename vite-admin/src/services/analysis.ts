import { getComparisonObservations } from "./v3";
import type { HardwareComparison } from "@/type/v3";
import { changeLabels } from "../pages/shared/hardwareChanges";

const invalid = () => new Error("硬件变化响应无效，请刷新后重试");
const validate = (row: HardwareComparison) => {
  if (!Number.isSafeInteger(row?.assetId) || !Array.isArray(row.observations) || row.observations.length > 2 ||
    !Array.isArray(row.changes) || !Array.isArray(row.compared) ||
    row.observations.some(item => !item?.observedAt) || (row.observations.length < 2 && row.compared.length) ||
    row.changes.some(change => !Object.prototype.hasOwnProperty.call(changeLabels, change.field) || !row.compared.includes(change.field) ||
      change.before == null || change.after == null)) throw invalid();
};

export const fetchAssetComparison = async (id: number, signal?: AbortSignal) => {
  if (!Number.isSafeInteger(id) || id < 1) throw invalid();
  const page = await getComparisonObservations(id - 1, id, signal);
  if (page.pagination.throughAssetId !== id || page.pagination.nextAfterAssetId !== null ||
    page.data.length !== 1 || page.data[0].assetId !== id) throw invalid();
  validate(page.data[0]);
  return page.data[0];
};

export const fetchComparisonObservations = async (signal?: AbortSignal): Promise<HardwareComparison[]> => {
  const observations: HardwareComparison[] = [];
  let afterAssetId = 0;
  let throughAssetId = 0;
  for (;;) {
    const page = await getComparisonObservations(afterAssetId, throughAssetId, signal);
    const { throughAssetId: upper, nextAfterAssetId: next } = page.pagination;
    if (!Number.isSafeInteger(upper) || upper < 0 || (afterAssetId > 0 && upper !== throughAssetId)) {
      throw new Error("历史采集分页游标无效，请刷新后重试");
    }
    throughAssetId = upper;
    if (!Array.isArray(page.data)) throw invalid();
    for (const row of page.data) {
      validate(row);
      if (row.assetId <= afterAssetId || row.assetId > upper) throw invalid();
      observations.push(row);
      afterAssetId = row.assetId;
    }
    if (next === null) return observations;
    if (!page.data.length || next !== afterAssetId || next >= throughAssetId) {
      throw new Error("历史采集分页游标无效，请刷新后重试");
    }
  }
};
