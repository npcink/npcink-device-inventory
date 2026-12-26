import type { AssetEvent, AssetReference } from "@/type/v3";
import { getArray, getRecord } from "@/utils/hardwareAudit";
import { normalizeAssetStatus } from "@/pages/shared/assets";
import { EVENT_TYPE_OPTIONS, MANUAL_RECORD_OPTIONS } from "@/pages/shared/options";
import { fieldText, optionLabel, statusLabel } from "@/pages/shared/presentation";

export const AUTO_RECORD_FIELDS: Record<string, string> = {
  name: "姓名",
  owner: "姓名",
  ownerName: "姓名",
  owner_name: "姓名",
  state: "设备状态",
  status: "设备状态",
  number: "设备编号",
  assetNumber: "设备编号",
  asset_number: "设备编号",
  department: "部门",
  ip: "IP",
  primary_ip: "IP",
  primaryIp: "IP",
  purchase: "采购价",
  purchasePrice: "采购价",
  purchase_price: "采购价",
  depreciation: "二手市场价",
  secondHandMarketValue: "二手市场价",
  financialResidualValue: "登记净值",
  residual_value: "二手市场价",
  financial_residual_value: "登记净值",
};

export const normalizeAutoRecordField = (fieldName: string) => {
  const normalized = String(fieldName || "").split(".").pop() || "";
  return AUTO_RECORD_FIELDS[normalized] || "";
};

export const formatAutoRecordValue = (option: string, value: unknown) => {
  const text = fieldText(value);
  if (text === "-") {
    return "-";
  }
  if (option === "设备状态") {
    return statusLabel(normalizeAssetStatus(text));
  }
  return text;
};

export const changeActorName = (event: AssetEvent) => {
  const payload = getRecord(event.payload);
  return fieldText(payload.operatorName || event.actorName || "系统");
};

export const changeTypeLabel = (event: AssetEvent) => {
  const payload = getRecord(event.payload);
  const manualItem = fieldText(payload.changeItem || payload.targetDepartment);
  if (manualItem !== "-") {
    return manualItem;
  }
  const fieldLabel = normalizeAutoRecordField(event.fieldName);
  if (fieldLabel) {
    return fieldLabel;
  }
  if (event.eventType === "manual_change") {
    return "手动";
  }
  if (event.eventType === "bulk_updated") {
    return "批量";
  }
  if (event.eventSource === "admin" && event.eventType === "observation_received") return "人工复核";
  if (event.eventType === "observation_received") {
    return "采集";
  }
  if (event.eventType === "owner_filled") return "补充使用人";
  return optionLabel([...EVENT_TYPE_OPTIONS, ...MANUAL_RECORD_OPTIONS], event.eventType);
};

export const changeContentText = (event: AssetEvent) => {
  const payload = getRecord(event.payload);
  const changedFields = getArray(payload.changedFields)
    .map((item) => getRecord(item))
    .map((item) => fieldText(item.label || normalizeAutoRecordField(String(item.field || item.name || "")) || item.field || item.name))
    .filter((item) => item !== "-");
  if (changedFields.length) {
    return `批量修改：${changedFields.join("、")}`;
  }

  if (event.oldValue || event.newValue) {
    const type = changeTypeLabel(event);
    return `${type}：${formatAutoRecordValue(type, event.oldValue)} → ${formatAutoRecordValue(type, event.newValue)}`;
  }

  if (event.eventType === "owner_filled" && payload.new_owner_name) {
    return `使用人：${fieldText(payload.old_owner_name)} → ${fieldText(payload.new_owner_name)}`;
  }
  const messageText = fieldText(event.message);
  if (messageText !== "-") {
    return messageText
      .replace("Asset created in admin.", "后台创建资产")
      .replace("Asset updated in admin.", "后台更新资产")
      .replace("Asset created from table import.", "通过表格新增资产")
      .replace("Asset updated from table import.", "通过表格更新资产")
      .replace("Asset marked as deleted.", "资产已归档")
      .replace("Asset created from first observation.", "首次采集创建资产")
      .replace("Device observation received.", "客户端采集数据已接收")
      .replace("Observation received from client.", "客户端采集数据已接收");
  }
  return "-";
};

export const changeAssetLabelParts = (asset: AssetReference | undefined) => {
  if (!asset) {
    return { name: "-", suffix: "" };
  }
  const name = fieldText(asset.name);
  const suffix = asset.assetNumber.trim();
  return { name: name || "-", suffix };
};
