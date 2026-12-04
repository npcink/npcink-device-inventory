const dateOnly = /^\d{4}-\d{2}-\d{2}$/;
const wallTime = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:\.\d+)?$/;
const fixedOffset = /^([+-])(\d{2}):(\d{2})$/;

export const formatInventoryTime = (
  value: string | undefined,
  siteTimezone: string,
  sourceOffset?: string,
  dateOnlyOutput = false
) => {
  const text = value?.trim();
  if (!text) return "-";
  if (dateOnly.test(text)) return text;
  const normalized = text.replace(" ", "T");
  if (wallTime.test(text) && !sourceOffset) {
    const raw = dateOnlyOutput ? text.slice(0, 10) : text;
    return sourceOffset === "" ? `${raw}（原记录时间）` : raw;
  }
  const date = new Date(wallTime.test(text) ? normalized + sourceOffset : normalized);
  if (Number.isNaN(date.getTime())) return text;
  const offset = fixedOffset.exec(siteTimezone);
  const instant = offset
    ? new Date(date.getTime() + (offset[1] === "-" ? -1 : 1) * (Number(offset[2]) * 60 + Number(offset[3])) * 60_000)
    : date;
  const options: Intl.DateTimeFormatOptions = {
    timeZone: offset ? "UTC" : siteTimezone || undefined,
    year: "numeric", month: "2-digit", day: "2-digit",
    ...(!dateOnlyOutput && { hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }),
  };
  try {
    return new Intl.DateTimeFormat("zh-CN", options).format(instant);
  } catch {
    return text;
  }
};
