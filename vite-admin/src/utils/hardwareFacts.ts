import type { Asset, JsonRecord } from "@/type/v3";

export const toNumber = (value: unknown) => {
  const number = typeof value === "number" ? value : Number(value || 0);
  return Number.isFinite(number) ? number : 0;
};

export const formatBytes = (value: unknown) => {
  const bytes = typeof value === "number" ? value : Number(value || 0);
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return "-";
  }
  const units = ["B", "KB", "MB", "GB", "TB", "PB"];
  let size = bytes;
  let index = 0;
  while (size >= 1024 && index < units.length - 1) {
    size /= 1024;
    index += 1;
  }
  return `${Number(size.toFixed(size >= 10 ? 0 : 1))} ${units[index]}`;
};

export const getRecord = (value: unknown): JsonRecord =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as JsonRecord)
    : {};

export const getArray = (value: unknown): JsonRecord[] =>
  Array.isArray(value) ? value.filter((item) => item && typeof item === "object") as JsonRecord[] : [];

export const firstText = (...values: unknown[]) => {
  for (const value of values) {
    if (typeof value === "string" && value.trim() !== "") {
      return value;
    }
    if (typeof value === "number" && Number.isFinite(value)) {
      return String(value);
    }
  }
  return "";
};

const hardwareMemoryRecords = (hardware: JsonRecord): JsonRecord[] =>
  [getRecord(hardware.memory).modules, hardware.memory, hardware.mem, hardware.memLayout]
    .map(getArray).find((items) => items.length) || [];

// Uploads store module facts under memory.modules; aggregate RAM is not a DIMM.
export const hardwareMemoryModules = (hardware: JsonRecord): JsonRecord[] => {
  const kind = getRecord(hardware.memory).kind;
  if (kind === "unified") return [];
  const modules = hardwareMemoryRecords(hardware);
  return modules.filter((item) => toNumber(item.size) > 0 && (
    kind === "dimm" ||
    modules.length > 1 ||
    (firstText(item.bank).toLowerCase() !== "unified memory" && Boolean(firstText(item.bank, item.partNum, item.serialNum, item.formFactor))) ||
    /^(?:DDR|LPDDR)/i.test(firstText(item.type))
  ));
};

export const hardwareDiskRecords = (hardware: JsonRecord): JsonRecord[] =>
  [hardware.disks, hardware.disk, hardware.diskLayout].map(getArray).find((items) => items.length) || [];

export const isDiskVolume = (disk: JsonRecord) => Boolean(disk.mount || disk.fsType) &&
  !firstText(disk.model, disk.serialNum, disk.serial, disk.interfaceType, disk.pnpDeviceId);

const componentText = (...values: unknown[]) => {
  const text = firstText(...values).trim();
  return /^(?:unknown|undefined|none|n\/a|not specified|0)$/i.test(text) ? "" : text;
};

export const memoryModuleRows = (hardware: JsonRecord) => hardwareMemoryModules(hardware).map((item, index) => ({
  key: `memory-${index}`,
  label: `内存 ${index + 1}`,
  slot: componentText(item.bank),
  capacity: formatBytes(item.size),
  size: toNumber(item.size),
  type: componentText(item.type, item.memoryType),
  brand: /^[0-9a-f]{4,8}$/i.test(componentText(item.manufacturer)) ? `厂商代码 ${componentText(item.manufacturer)}` : componentText(item.manufacturer),
  model: componentText(item.partNum),
  frequency: toNumber(item.clockSpeed || item.clock) > 0 ? `${toNumber(item.clockSpeed || item.clock)} ${firstText(item.speedUnit) || "（单位未记录）"}` : "",
}));

export const diskComponentRows = (hardware: JsonRecord) => hardwareDiskRecords(hardware).map((item, index) => ({
  key: `disk-${index}`,
  label: `${isDiskVolume(item) ? "卷" : "硬盘"} ${index + 1}`,
  isVolume: isDiskVolume(item),
  model: componentText(item.model, item.name),
  capacity: formatBytes(item.size),
  type: componentText(item.type, item.mediaType),
  brand: componentText(item.vendor, item.manufacturer),
  interface: componentText(item.interfaceType),
  mount: componentText(item.mount),
}));

const VIRTUAL_GRAPHICS_PATTERN = /(?:orayidd|virtual\s+(?:display|graphics|monitor)|remote\s+display|iddsample|parsec.*display|microsoft\s+remote\s+display)/i;

export const isVirtualGraphicsController = (controller: JsonRecord) =>
  VIRTUAL_GRAPHICS_PATTERN.test(firstText(controller.model, controller.name, controller.vendor, controller.videoProcessor));

export const physicalGraphicsControllers = (graphics: JsonRecord) =>
  getArray(graphics.controllers).filter((controller) => !isVirtualGraphicsController(controller));

export const inferredGraphicsForFallbackDriver = (cpu: unknown) => {
  const text = firstText(cpu);
  const intelModel = text.match(/\bi[3579]-(\d{4,5})([A-Z]*)\b/i);
  if (intelModel) {
    const model = intelModel[1];
    const suffix = intelModel[2].toUpperCase();
    if (suffix.includes("F")) {
      return "显卡驱动未识别";
    }
    if (/^[89]\d{3}$/.test(model)) {
      return "UHD 630（驱动未识别）";
    }
    return "Intel 核显（驱动未识别）";
  }
  return "显卡驱动未识别";
};

const displayResolution = (display: JsonRecord) => {
  const width = firstText(display.currentResX, display.resolutionX);
  const height = firstText(display.currentResY, display.resolutionY);
  return width && height ? `${width} x ${height}` : "";
};

export const hardwareSummary = (summary: JsonRecord, hardware: JsonRecord) => {
  const cpu = getRecord(hardware.cpu);
  const graphics = getRecord(hardware.graphics);
  const controllers = physicalGraphicsControllers(graphics);
  const graphicsModel = firstText(controllers[0]?.model).trim();
  const graphicsVendor = firstText(controllers[0]?.vendor).trim();
  // Prefer the original model over summaries generated by older agents.
  const graphicsLabel = graphicsModel && (
    !graphicsVendor || graphicsModel.toLowerCase().startsWith(graphicsVendor.toLowerCase())
      ? graphicsModel
      : `${graphicsVendor} ${graphicsModel}`
  );
  const system = getRecord(hardware.system);
  const baseboard = getRecord(hardware.baseboard);
  const displays = getArray(graphics.displays);
  const disks = diskComponentRows(hardware);
  const memory = memoryModuleRows(hardware);
  const net = getRecord(hardware.net);

  return {
    platform: firstText(summary.platform, getRecord(hardware.os).platform, "Windows"),
    cpu: firstText(summary.cpu, cpu.brand, cpu.model, cpu.manufacturer),
    graphics: firstText(
      graphicsLabel,
      VIRTUAL_GRAPHICS_PATTERN.test(firstText(summary.graphics)) ? "" : summary.graphics,
    ),
    deviceModel: firstText(summary.device_model, system.model),
    baseboard: firstText(baseboard.model, baseboard.serial, system.model),
    memoryLines: memory.map((item) => [
      item.slot || item.label, item.capacity, item.type, item.brand, item.model, item.frequency,
    ].filter(Boolean).join(" · ")),
    display: displays[0] && displayResolution(displays[0])
      ? `${displayResolution(displays[0])}${displays[0].currentRefreshRate ? ` (${displays[0].currentRefreshRate} 赫兹)` : ""}`
      : "",
    displayModel: firstText(displays[0]?.model),
    primaryDisk: disks[0] ? [disks[0].model, disks[0].capacity, disks[0].type, disks[0].interface, disks[0].mount].filter(Boolean).join(" · ") : "",
    primaryIp: firstText(summary.primary_ip, net.ip4, net.defaultGateway),
  };
};

export const assetHardwareContext = (asset?: Asset | null) => {
  const latestSummary = getRecord(asset?.latestObservation?.summary);
  const latestHardware = getRecord(asset?.latestObservation?.hardware);
  const manualHardware = getRecord(getRecord(asset?.metadata).manualHardware);
  const manualRaw = getRecord(manualHardware.raw);
  const hasLatestHardware = Object.keys(latestSummary).length > 0 || Object.keys(latestHardware).length > 0;
  const summary = hasLatestHardware
    ? latestSummary
    : {
        cpu: manualHardware.cpu,
        graphics: manualHardware.graphics,
        device_model: firstText(manualHardware.deviceModel, getRecord(manualRaw.system).model),
        primary_ip: manualHardware.ip,
        platform: getRecord(manualRaw.os).platform,
      };
  const hardware = hasLatestHardware ? latestHardware : manualRaw;
  return {
    summary,
    hardware,
    manualHardware,
    extracted: hardwareSummary(getRecord(summary), getRecord(hardware)),
    hasLatestHardware,
  };
};

export const hardwareMemoryBytes = (asset: Asset) => {
  const { summary, hardware } = assetHardwareContext(asset);
  const summaryBytes = toNumber(summary.memory_bytes);
  if (summaryBytes > 0) {
    return summaryBytes;
  }
  const records = hardwareMemoryRecords(hardware);
  const moduleBytes = records.reduce((total, item) => total + toNumber(item.size), 0);
  return moduleBytes || toNumber(getRecord(getRecord(hardware.memory).system).total) || toNumber(getRecord(hardware.mem).total);
};
