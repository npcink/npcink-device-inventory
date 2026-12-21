import type { HardwareComparison } from "@/type/v3";
import { formatBytes } from "@/utils/hardwareAudit";

export const changeLabels = { platform: "操作系统", cpu: "CPU", memoryBytes: "内存", diskBytes: "硬盘", model: "主板/机型", graphics: "显卡" };

export const describeChange = (change: HardwareComparison["changes"][number]) => {
  const display = (value: string | number) => typeof value === "number" ? formatBytes(value) : value;
  const before = display(change.before);
  const after = display(change.after);
  const exact = before === after && typeof change.before === "number";
  return { field: changeLabels[change.field], before: exact ? `${change.before} B` : before, after: exact ? `${change.after} B` : after };
};
