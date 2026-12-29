type Row = Record<string, unknown>;

export type JobEconomics = {
  sold: number | null;
  confirmed: number | null;
  unconfirmed: number | null;
  planned: number | null;
  incomplete: boolean;
};
export type VisiblePlan = {
  jobNo: string;
  jobTaskNo: string;
  jobPlanNo: string;
  soldHours: number;
  unitPrice: number | null;
};
export type RateBreakdown = {
  rate: number;
  confirmedHours: number;
  unconfirmedHours: number;
  plannedHours: number;
};
export type LineEconomics = JobEconomics & {
  soldHours: number | null;
  soldRate: number | null;
  rates: RateBreakdown[];
  excluded: boolean;
};

const code = (v: unknown) => String(v ?? "").trim().toUpperCase().replace(/^(\d+)\.0+$/, "$1");
const normalized = (v: unknown) => String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
export function numeric(v: unknown): number | null {
  if (v == null || String(v).trim() === "") return null;
  const n = Number(String(v).trim().replace(",", "."));
  return Number.isFinite(n) ? n : null;
}
function billable(v: unknown): boolean | null {
  const s = normalized(v);
  if (["true", "1", "si", "yes", "y"].includes(s)) return true;
  if (["false", "0", "no", "n"].includes(s)) return false;
  return null;
}
const canceled = new Set(["cancellata", "canceled", "cancelled", "annullata"]);
export const jobEconomicsKey = code;
export function planKey(job: unknown, task: unknown, plan: unknown): string {
  const parts = [job, task, plan].map(code);
  return parts.every(Boolean) ? parts.join("|") : "";
}
const empty = (): JobEconomics => ({ sold: null, confirmed: null, unconfirmed: null, planned: null, incomplete: false });

export function sumJobEconomics(values: (JobEconomics | undefined)[]): JobEconomics {
  const total = empty();
  for (const value of values) {
    if (!value) { total.incomplete = true; continue; }
    total.incomplete ||= value.incomplete;
    for (const key of ["sold", "confirmed", "unconfirmed", "planned"] as const) {
      if (value[key] != null) total[key] = (total[key] ?? 0) + value[key]!;
    }
  }
  return total;
}

// Scope both NAV and ZDT to the actual visible planning lines.
export function buildVisibleEconomics(visible: VisiblePlan[], revenue: Row[], today: string) {
  const plans = new Map<string, VisiblePlan | null>();
  const jobKeys = new Map<string, Set<string>>();
  for (const plan of visible) {
    const job = code(plan.jobNo);
    if (!jobKeys.has(job)) jobKeys.set(job, new Set());
    const key = planKey(job, plan.jobTaskNo, plan.jobPlanNo);
    jobKeys.get(job)!.add(key);
    if (!key) continue;
    if (!plans.has(key)) plans.set(key, plan);
    else {
      const previous = plans.get(key);
      if (!previous || previous.soldHours !== plan.soldHours || previous.unitPrice !== plan.unitPrice) plans.set(key, null);
    }
  }
  const rows = new Map<string, Row[]>();
  for (const row of revenue) {
    const key = planKey(row["Codice commessa"], row["Codice task"], row["Numero riga commessa"]);
    if (!plans.has(key) || canceled.has(normalized(row["Stato Attivita"]))) continue;
    if (!rows.has(key)) rows.set(key, []);
    rows.get(key)!.push(row);
  }
  const lines = new Map<string, LineEconomics>();
  for (const [key, plan] of plans) {
    const value: LineEconomics = { ...empty(), soldHours: null, soldRate: null, rates: [], excluded: false };
    lines.set(key, value);
    const matches = rows.get(key) ?? [];
    const flags = matches.map(row => billable(row["ToBill CRM"]));
    if (!matches.length || flags.includes(null)) value.incomplete = true;
    if (!flags.includes(true)) {
      if (flags.length && flags.every(flag => flag === false)) {
        value.excluded = true;
        value.sold = value.confirmed = value.unconfirmed = value.planned = 0;
      } else value.incomplete = true;
      continue;
    }
    if (!plan || plan.unitPrice == null || plan.unitPrice < 0 || !Number.isFinite(plan.soldHours) || plan.soldHours < 0) {
      value.incomplete = true;
    } else {
      value.soldHours = plan.soldHours;
      value.soldRate = plan.unitPrice;
      value.sold = plan.soldHours * plan.unitPrice;
    }
    const rates = new Map<number, RateBreakdown>();
    for (const row of matches) {
      if (billable(row["ToBill CRM"]) !== true) continue;
      const day = String(row.Data ?? "").slice(0, 10);
      const price = numeric(row["Prezzo unitario NAV"]);
      const total = numeric(row["Ore valorizzate"]);
      const confirmed = numeric(row["Ore valorizzate confermate"]);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || row["Esito valorizzazione"] !== "Valorizzata"
        || price == null || price < 0 || total == null || confirmed == null
        || total < 0 || confirmed < 0 || confirmed > total + 0.00001) {
        value.incomplete = true;
        continue;
      }
      if (!rates.has(price)) rates.set(price, { rate: price, confirmedHours: 0, unconfirmedHours: 0, plannedHours: 0 });
      const rate = rates.get(price)!;
      if (day > today) rate.plannedHours += total;
      else {
        rate.confirmedHours += confirmed;
        rate.unconfirmedHours += Math.max(0, total - confirmed);
      }
    }
    value.rates = Array.from(rates.values()).sort((a, b) => a.rate - b.rate);
    for (const rate of value.rates) {
      value.confirmed = (value.confirmed ?? 0) + rate.confirmedHours * rate.rate;
      value.unconfirmed = (value.unconfirmed ?? 0) + rate.unconfirmedHours * rate.rate;
      value.planned = (value.planned ?? 0) + rate.plannedHours * rate.rate;
    }
  }
  const values = new Map<string, JobEconomics>();
  for (const [job, keys] of jobKeys) {
    values.set(job, sumJobEconomics(Array.from(keys, key => lines.get(key))));
  }
  return { values, lines };
}
