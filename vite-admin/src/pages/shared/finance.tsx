import type { Asset, JsonRecord } from "@/type/v3";
import { firstText, getRecord } from "@/utils/hardwareFacts";
import { formatDate, formatDateOnly, formatLedgerDate, formatLedgerDateOnly } from "@/pages/shared/presentation";

export const assetPurchaseRecord = (asset: Asset | null): JsonRecord => {
  const purchase = getRecord(getRecord(asset?.metadata).purchase);
  return Object.keys(purchase).length ? purchase : {};
};

export const isComputerAsset = (asset?: Asset | null) =>
  asset?.assetType === "computer";

export const assetPurchaseDateText = (asset: Asset) => {
  const purchase = getRecord(getRecord(asset.metadata).purchase);
  return firstText(purchase.order_time);
};

export const financialResidualMode = (asset?: Asset | null) => {
  const mode = getRecord(asset?.metadata?.finance).financial_residual_mode;
  return mode === "manual" || mode === "auto" ? mode : (asset?.financialResidualValue ?? 0) > 0 ? "manual" : "auto";
};

// Never present an old automatic estimate as a manually recorded amount.
export const effectiveFinancialResidualValue = (asset: Asset): number | null =>
  asset.status === "retired" ? 0 : financialResidualMode(asset) === "manual" ? asset.financialResidualValue : null;

export const assetUpdateTimeText = (asset: Asset) =>
  asset.latestObservation?.observedAt ? formatDate(asset.latestObservation.observedAt) : formatLedgerDate(asset.updatedAt);

export const assetUpdateDateText = (asset: Asset) =>
  asset.latestObservation?.observedAt ? formatDateOnly(asset.latestObservation.observedAt) : isComputerAsset(asset) ? "暂无记录" : formatLedgerDateOnly(asset.updatedAt);
