import { inventoryDay } from "./inventoryTime";
import { SiteTimezone } from "@/utils";
import { carryingValue, estimate, renewal, residualMode } from "./planning";
import type { Asset, InventorySettings, JsonRecord } from "@/type/v3";
import { firstText, getRecord } from "@/utils/hardwareAudit";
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

const siteDay = (now = new Date()) => inventoryDay(now, SiteTimezone);

export const calculateFinancialResidualValue = (
  price: number, date: string, depreciationPeriodMonths: number, defaultResidualRate: number, now = new Date()
) => estimate(price, date, { depreciationPeriodMonths, defaultResidualRate }, siteDay(now));

export type FinancialResidualMode = "auto" | "manual";
export const financialResidualMode = (asset?: Asset | null): FinancialResidualMode =>
  residualMode(getRecord(asset?.metadata?.finance).financial_residual_mode, asset?.financialResidualValue ?? 0);

const valueFacts = (asset: Asset) => ({
  status: asset.status, purchasePrice: asset.purchasePrice, purchaseDate: assetPurchaseDateText(asset),
  configuredResidualMode: financialResidualMode(asset), recordedFinancialResidualValue: asset.financialResidualValue,
});

export const calculatedFinancialResidualForAsset = (asset: Asset, settings?: InventorySettings) =>
  settings ? estimate(asset.purchasePrice, assetPurchaseDateText(asset), settings, siteDay()) : null;

export const effectiveFinancialResidualValue = (asset: Asset, settings?: InventorySettings): number | null =>
  carryingValue(valueFacts(asset), settings, siteDay());

export const renewalForAsset = (asset: Asset, settings: InventorySettings, now: Date) => {
  const { memoryBytes, diskBytes } = asset.inventoryHardware!;
  return renewal({ ...valueFacts(asset), assetType: asset.assetType, memoryBytes, diskBytes }, settings, siteDay(now));
};

export const assetUpdateTimeText = (asset: Asset) =>
  asset.latestObservation?.observedAt ? formatDate(asset.latestObservation.observedAt) : formatLedgerDate(asset.updatedAt);

export const assetUpdateDateText = (asset: Asset) =>
  asset.latestObservation?.observedAt ? formatDateOnly(asset.latestObservation.observedAt) : formatLedgerDateOnly(asset.updatedAt);
