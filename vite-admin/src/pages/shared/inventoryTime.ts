const dateOnly = /^\d{4}-\d{2}-\d{2}$/;
const wallTime = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:\.\d+)?$/;
const fixedOffset = /^([+-])(\d{2}):(\d{2})$/;

const siteCalendar = (date: Date, zone: string) => {
  const offset = fixedOffset.exec(zone);
  const instant = offset
    ? new Date(date.getTime() + (offset[1] === "-" ? -1 : 1) * (Number(offset[2]) * 60 + Number(offset[3])) * 60_000)
    : date;
  return { instant, timeZone: offset ? "UTC" : zone || undefined };
};

// Machine-readable ledger date: do not parse a localized display label.
export const inventoryDay = (date: Date, zone: string) => {
  const { instant, timeZone } = siteCalendar(date, zone);
  if (timeZone === "UTC") return instant.toISOString().slice(0, 10);
  const parts = new Intl.DateTimeFormat("en", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(instant);
  return ["year", "month", "day"].map(key => parts.find(part => part.type === key)?.value).join("-");
};

export const formatInventoryTime = (
  value: string | undefined,
  siteTimezone: string,
  { labelUnzoned = false, dateOnlyOutput = false }: { labelUnzoned?: boolean; dateOnlyOutput?: boolean } = {}
) => {
  const text = value?.trim();
  if (!text) return "-";
  if (dateOnly.test(text)) return text;
  const normalized = text.replace(" ", "T");
  // Unzoned ledger times can come from a backup or an earlier database clock.
  if (wallTime.test(text)) {
    const raw = dateOnlyOutput ? text.slice(0, 10) : text;
    return labelUnzoned ? `${raw}（原记录时间）` : raw;
  }
  if (!/(?:Z|[+-]\d{2}:\d{2})$/i.test(normalized)) return text;
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) return text;
  const { instant, timeZone } = siteCalendar(date, siteTimezone);
  const options: Intl.DateTimeFormatOptions = {
    timeZone,
    year: "numeric", month: "2-digit", day: "2-digit",
    ...(!dateOnlyOutput && { hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }),
  };
  try {
    return new Intl.DateTimeFormat("zh-CN", options).format(instant);
  } catch {
    return text;
  }
};
