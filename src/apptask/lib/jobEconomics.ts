type Row = Record<string, unknown>;

export type JobEconomics = {
  sold: number | null;
  confirmed: number | null;
  unconfirmed: number | null;
  planned: number | null;
  incomplete: boolean;
};

const code = (v: unknown) => String(v ?? "").trim().toUpperCase().replace(/^(\d+)\.0+$/, "$1");
const normalized = (v: unknown) => String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
function numeric(v: unknown): number | null {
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

// NAV planning lines may occur more than once for different resources.
// Count each job/task/plan once, and flag conflicting values instead of choosing one.
export function buildJobEconomics(jobs: Row[], revenue: Row[], today: string): Map<string, JobEconomics> {
  const result = new Map<string, JobEconomics>();
  const get = (job: string) => {
    let value = result.get(job);
    if (!value) {
      value = { sold: null, confirmed: null, unconfirmed: null, planned: null, incomplete: false };
      result.set(job, value);
    }
    return value;
  };
  // Only NAV lines explicitly associated with a billable ZDT activity are valued.
  const billablePlans = new Map<string, boolean | null>();
  const planKey = (job: string, task: string, plan: string) => [job, task, plan].join("|");
  for (const row of revenue) {
    const job = code(row["Codice commessa"]);
    const task = code(row["Codice task"]);
    const plan = code(row["Numero riga commessa"]);
    if (!job || !task || !plan || canceled.has(normalized(row["Stato Attivita"]))) continue;
    const key = planKey(job, task, plan);
    const flag = billable(row["ToBill CRM"]);
    if (flag === true || !billablePlans.has(key)) billablePlans.set(key, flag);
    else if (flag === null && billablePlans.get(key) !== true) billablePlans.set(key, null);
  }
  const plans = new Map<string, Map<string, { quantity: number; price: number } | null>>();
  for (const row of jobs) {
    const job = code(row.JobNo);
    if (!job) continue;
    const entry = get(job);
    const task = code(row.JobTaskNo);
    const plan = code(row.JobPlanNo);
    const flag = billablePlans.get(planKey(job, task, plan));
    if (flag === false) { entry.sold ??= 0; continue; }
    if (flag !== true) { entry.incomplete = true; continue; }
    const quantity = numeric(row.Quantity);
    const price = numeric(row["Unit Price"]);
    if (!task || !plan || quantity == null || price == null || quantity < 0 || price < 0) {
      entry.incomplete = true;
      continue;
    }
    if (!plans.has(job)) plans.set(job, new Map());
    const group = plans.get(job)!;
    const key = task + "|" + plan;
    if (!group.has(key)) group.set(key, { quantity, price });
    else {
      const previous = group.get(key);
      if (!previous || previous.quantity !== quantity || previous.price !== price) {
        group.set(key, null);
        entry.incomplete = true;
      }
    }
  }
  plans.forEach((lines, job) => {
    const entry = get(job);
    for (const line of lines.values()) {
      if (line) entry.sold = (entry.sold ?? 0) + line.quantity * line.price;
    }
  });
  for (const row of revenue) {
    const job = code(row["Codice commessa"]);
    if (!job || canceled.has(normalized(row["Stato Attivita"]))) continue;
    const entry = get(job);
    const flag = billable(row["ToBill CRM"]);
    if (flag === false) {
      entry.confirmed ??= 0; entry.unconfirmed ??= 0; entry.planned ??= 0;
      continue;
    }
    const day = String(row.Data ?? "").slice(0, 10);
    const price = numeric(row["Prezzo unitario NAV"]);
    const total = numeric(row["Ore valorizzate"]);
    const confirmed = numeric(row["Ore valorizzate confermate"]);
    if (flag !== true || !/^\d{4}-\d{2}-\d{2}$/.test(day)
      || row["Esito valorizzazione"] !== "Valorizzata" || price == null || price < 0
      || total == null || confirmed == null || total < 0 || confirmed < 0 || confirmed > total + 0.00001) {
      entry.incomplete = true;
      continue;
    }
    entry.confirmed ??= 0; entry.unconfirmed ??= 0; entry.planned ??= 0;
    if (day > today) entry.planned += total * price;
    else {
      entry.confirmed += confirmed * price;
      entry.unconfirmed += Math.max(0, total - confirmed) * price;
    }
  }
  result.forEach((entry) => {
    if (entry.sold == null || entry.confirmed == null) entry.incomplete = true;
  });
  return result;
}

export function sumJobEconomics(values: (JobEconomics | undefined)[]): JobEconomics {
  const total: JobEconomics = { sold: null, confirmed: null, unconfirmed: null, planned: null, incomplete: false };
  for (const value of values) {
    if (!value) { total.incomplete = true; continue; }
    total.incomplete ||= value.incomplete || value.sold == null || value.confirmed == null;
    for (const key of ["sold", "confirmed", "unconfirmed", "planned"] as const) {
      if (value[key] != null) total[key] = (total[key] ?? 0) + value[key]!;
    }
  }
  return total;
}

export const jobEconomicsKey = code;
