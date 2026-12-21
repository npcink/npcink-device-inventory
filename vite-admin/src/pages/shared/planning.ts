// Pure domain code, also imported directly by the local Node CLI. No browser globals.
export interface ValueFacts {
  status: string;
  purchasePrice: number;
  purchaseDate: string | null;
  configuredResidualMode: unknown;
  recordedFinancialResidualValue: number;
}
interface ValueSettings { depreciationPeriodMonths: number; defaultResidualRate: number }
interface RenewalSettings extends ValueSettings {
  renewalAgeYears: number; renewalMinMemoryGb: number; renewalMinDiskGb: number; renewalMaxResidualRate: number;
}

// Treat ledger dates as calendar dates. UTC here is just an arithmetic coordinate.
const day = (text: string | null) => {
  if (!text || !/^\d{4}-\d{2}-\d{2}(?:[ T](?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?)?$/.test(text)) return null;
  const date = new Date(`${text.slice(0, 10)}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === text.slice(0, 10) ? date : null;
};

export const estimate = (price: number, purchased: string | null, settings: ValueSettings, today: string) => {
  const start = day(purchased);
  const now = day(today);
  if (!start || !now || !(price > 0)) return null;
  const term = Math.max(1, Math.round(settings.depreciationPeriodMonths));
  const rate = Math.min(100, Math.max(0, settings.defaultResidualRate));
  const elapsed = (now.getUTCFullYear() - start.getUTCFullYear()) * 12 + now.getUTCMonth() - start.getUTCMonth()
    - (now.getUTCDate() < start.getUTCDate() ? 1 : 0);
  const terminal = price * (rate / 100);
  const monthly = (price - terminal) / term;
  return Math.round(Math.max(terminal, price - monthly * Math.min(term, Math.max(0, elapsed))) * 100) / 100;
};

export const residualMode = (mode: unknown, recorded: number) =>
  mode === "manual" || mode === "auto" ? mode : recorded > 0 ? "manual" : "auto";

export const carryingValue = (facts: ValueFacts, settings: ValueSettings | undefined, today: string) => {
  if (facts.status === "retired") return 0;
  const recorded = facts.recordedFinancialResidualValue;
  if (residualMode(facts.configuredResidualMode, recorded) === "manual") return recorded;
  const calculated = settings && estimate(facts.purchasePrice, facts.purchaseDate, settings, today);
  return calculated ?? (recorded > 0 ? recorded : null);
};

export const renewal = (
  facts: ValueFacts & { assetType: string; memoryBytes: number | null; diskBytes: number | null },
  settings: RenewalSettings, today: string
) => {
  const reasons: string[] = [];
  const residual = carryingValue(facts, settings, today);
  if (facts.assetType !== "computer" || ["deleted", "retired"].includes(facts.status)) return { reasons, residual };
  const purchased = day(facts.purchaseDate);
  const now = day(today);
  if (purchased && now) {
    const years = (now.getTime() - purchased.getTime()) / (365.25 * 86400000);
    if (years >= settings.renewalAgeYears) reasons.push(`购置约 ${years.toFixed(1)} 年`);
  }
  const memory = (facts.memoryBytes ?? 0) / 1024 ** 3;
  const disk = (facts.diskBytes ?? 0) / 1024 ** 3;
  if (memory > 0 && memory < settings.renewalMinMemoryGb) reasons.push(`内存 ${Number(memory.toFixed(1))} GB`);
  if (disk > 0 && disk < settings.renewalMinDiskGb * 0.92) reasons.push(`硬盘 ${Number(disk.toFixed(0))} GB`);
  if (facts.status === "maintenance") reasons.push("当前处于维护状态");
  if (facts.purchasePrice > 0 && residual !== null) {
    const rate = residual / facts.purchasePrice * 100;
    if (rate <= settings.renewalMaxResidualRate) reasons.push(`账面净值率 ${Math.round(rate)}%`);
  }
  return { reasons, residual };
};
