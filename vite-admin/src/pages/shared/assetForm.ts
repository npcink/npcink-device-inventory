import type { Asset, AssetInput } from "@/type/v3";
import { getRecord } from "@/utils/hardwareAudit";
export type AssetFormValues = Omit<AssetInput, "metadata"> & {
  purpose?: string;
  numbers?: number;
  purchaser?: string;
  shopName?: string;
  link?: string;
  order?: string;
  orderTime?: string;
  platform?: string;
  payMethod?: string;
};

export const assetFormValuesToInput = (
  values: AssetFormValues,
  asset: Asset | null
): AssetInput => {
  const metadata = getRecord(asset?.metadata);
  const existingPurchase = getRecord(metadata.purchase);
  const purchase = { ...existingPurchase };
  // Absent fields were not edited; present empty values intentionally clear them.
  for (const [field, key] of [
    ["purchaser", "purchaser"], ["shopName", "shop_name"],
    ["link", "link"], ["order", "order"], ["orderTime", "order_time"],
    ["platform", "platform"], ["payMethod", "pay_method"],
  ] as const) {
    if (field in values) purchase[key] = values[field] || "";
  }
  if ("numbers" in values) purchase.numbers = Number(values.numbers || 0);
  const purchasePrice = "purchasePrice" in values ? Number(values.purchasePrice || 0) : asset?.purchasePrice || 0;
  const entered = values.financialResidualValue;
  const manual = entered != null && String(entered).trim() !== "";
  const financialResidualValue = manual ? Number(entered) : asset?.financialResidualValue ?? 0;

  return {
    assetType: values.assetType,
    assetNumber: values.assetNumber,
    name: values.name,
    ownerName: values.ownerName,
    department: values.department,
    status: values.status,
    category: values.category,
    purchasePrice,
    secondHandMarketValue: "secondHandMarketValue" in values
      ? Number(values.secondHandMarketValue || 0) : asset?.secondHandMarketValue || 0,
    financialResidualValue: (values.status ?? asset?.status) === "retired" ? 0 : financialResidualValue,
    metadata: {
      ...metadata,
      ...("purpose" in values ? { purpose: values.purpose || "" } : {}),
      purchase,
      ...(manual ? { finance: { ...getRecord(metadata.finance), financial_residual_mode: "manual" } } : {}),
    },
  };
};
