import { resolveTeamMemberName, TEAM_MEMBERS, type TeamGroup } from "../../teamMembers";
import type { Member, Task } from "../types";
import type { PlanningSettings } from "./assistedPlanning";
import type { Reconciliation } from "./zdtReconciliation";
import { isLeaveTask } from "./planning";

export type PlanningGroup = "BI" | "CRM";
export type RowBudget = {
  key: string; jobNo: string; task: string; row: string; group: PlanningGroup;
  resource: string; customer: string; description: string; sold: number;
  navLogged: number | null;
};
export type RowRecord = { job: RowBudget; logged: number; zdtLogged: number; confirmed: number; fullyConfirmed: boolean; reserved: number; remaining: number; toPlan: number };
const CRM = new Set(["CGSSWHOC", "CGSSWPMIC", "CGSSWRISC", "CGSWCRM", "PROGSWCRM"]);
const code = (v: unknown) => String(v ?? "").trim().toUpperCase().replace(/^(\d+)\.0+$/, "$1");
const qty = (v: unknown) => { const n = Number(String(v ?? "").replace(",", ".")); return Number.isFinite(n) ? Math.max(0, n) : 0; };
export const rowKey = (job: unknown, task: unknown, row: unknown) => [code(job), code(task), code(row)].join("|");
export function eligibleJob(value: unknown) {
  const m = code(value).match(/^CO(\d{2})\d+$/);
  return !!m && Number(m[1]) >= 25;
}
export function resourceGroup(value: unknown): PlanningGroup | undefined {
  const r = code(value);
  return r === "CGSSWPOW" ? "BI" : CRM.has(r) ? "CRM" : undefined;
}
export function memberInPlanningGroup(member: Member, group: PlanningGroup) {
  const groups = (Object.keys(TEAM_MEMBERS) as TeamGroup[]).filter(g => !!resolveTeamMemberName(member.name, g));
  if (groups.length) return groups.includes(group);
  return member.group === group.toLowerCase();
}

// A NAV planning line is counted once. Conflicting group or quantity assignments
// are withheld for review instead of assigning the same hours to two groups.
export type JobDiagnostic = { groups: Set<PlanningGroup>; reasons: Set<string> };
export function buildRowBudgets(rows: Record<string, unknown>[]): { budgets: Map<string, RowBudget>; conflicts: number; other: number; otherKeys: Set<string>; diagnostics: Map<string, JobDiagnostic> } {
  const candidates = new Map<string, RowBudget>();
  const conflicts = new Set<string>();
  const other = new Set<string>();
  const transfers = new Set<string>();
  const diagnostics = new Map<string, JobDiagnostic>();
  for (const r of rows) {
    const jobNo = code(r.JobNo), task = code(r.JobTaskNo), row = code(r.JobPlanNo);
    if (!eligibleJob(jobNo)) continue;
    const diagnostic = diagnostics.get(jobNo) ?? { groups: new Set<PlanningGroup>(), reasons: new Set<string>() };
    diagnostics.set(jobNo, diagnostic);
    if (!task || !row) { diagnostic.reasons.add("Righe senza task o numero riga NAV."); continue; }
    const key = rowKey(jobNo, task, row);
    if ([r["Plan Description"], r["Detail Description"]].some(v => /\bTRASFERT[AE]\b/i.test(String(v ?? "")))) {
      transfers.add(key); diagnostic.reasons.add("Righe di trasferta escluse dalla pianificazione."); continue;
    }
    const group = resourceGroup(r["Resource No"]);
    if (!group) { other.add(key); diagnostic.reasons.add("Righe assegnate fuori da BI e CRM o senza risorsa NAV."); continue; }
    const sold = qty(r.Quantity), resource = code(r["Resource No"]);
    const rawLogged = r["Ore Loggate"];
    const parsedLogged = rawLogged == null || String(rawLogged).trim() === "" ? NaN : Number(String(rawLogged).replace(",", "."));
    const navLogged = Number.isFinite(parsedLogged) && parsedLogged >= 0 ? parsedLogged : null;
    const previous = candidates.get(key);
    if (previous && (previous.group !== group || Math.abs(previous.sold - sold) > 0.00001 || previous.resource !== resource || previous.navLogged !== navLogged)) {
      conflicts.add(key); continue;
    }
    if (!previous) candidates.set(key, { key, jobNo, task, row, group, resource,
      customer: String(r["Customer Name"] ?? ""), description: String(r["Plan Description"] ?? "").trim(), sold, navLogged });
  }
  for (const k of other) if (candidates.has(k)) conflicts.add(k);
  for (const k of conflicts) {
    const job = candidates.get(k)?.jobNo;
    if (job) diagnostics.get(job)?.reasons.add("Assegnazione o quantità NAV in conflitto.");
    candidates.delete(k);
  }
  for (const b of candidates.values()) diagnostics.get(b.jobNo)?.groups.add(b.group);
  for (const k of conflicts) other.delete(k);
  for (const k of transfers) { candidates.delete(k); other.add(k); }
  return { budgets: candidates, conflicts: conflicts.size, other: other.size - transfers.size, otherKeys: other, diagnostics };
}
function dateKey(v: unknown) {
  const s = String(v ?? "").trim();
  const iso = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (iso) return `${iso[1]}-${iso[2].padStart(2, "0")}-${iso[3].padStart(2, "0")}`;
  const local = s.match(/^(\d{1,2})[/.](\d{1,2})[/.](\d{4})/);
  return local ? `${local[3]}-${local[2].padStart(2, "0")}-${local[1].padStart(2, "0")}` : "";
}
const desc = (v: unknown) => String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  .toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim();
// A job is already present if any of its activities exists in ZDT or AppTask.
export function existingPlanningJobs(rows: Record<string, unknown>[], tasks: Task[]) {
  const jobs = new Set<string>();
  for (const r of rows) { const job = code(r["Codice commessa"]); if (job) jobs.add(job); }
  for (const t of tasks) { const job = code(t.commessa); if (job) jobs.add(job); }
  return jobs;
}
export function taskRowKey(task: Task, budgets: Map<string, RowBudget>): string | undefined {
  if (task.navTask && task.navRow) {
    const k = rowKey(task.commessa, task.navTask, task.navRow);
    return budgets.has(k) ? k : undefined;
  }
  const matches = [...budgets.values()].filter(b => b.jobNo === code(task.commessa) && desc(b.description) && desc(b.description) === desc(task.description));
  return matches.length === 1 ? matches[0].key : undefined;
}
export function rowPlanningRecords(budgets: Map<string, RowBudget>, rows: Record<string, unknown>[], tasks: Task[],
  reconciliation: Reconciliation, today: string, settings: Record<string, PlanningSettings>,
  otherKeys: Set<string> = new Set()): { records: RowRecord[]; unmatched: number; uncertainJobs: Set<string> } {
  const logged = new Map<string, number>(), confirmed = new Map<string, number>(), reserved = new Map<string, number>();
  const uncertainJobs = new Set<string>();
  const byDescription = new Map<string, string[]>();
  for (const b of budgets.values()) {
    if (!desc(b.description)) continue;
    const k = b.jobNo + "|" + desc(b.description);
    byDescription.set(k, [...(byDescription.get(k) ?? []), b.key]);
  }
  let unmatched = 0;
  const add = (map: Map<string, number>, k: string, h: number) => map.set(k, (map.get(k) ?? 0) + h);
  for (const r of rows) {
    const job = code(r["Codice commessa"]), day = dateKey(r.Data);
    if (!eligibleJob(job) || !day || /annullat|cancellat|cancelled|canceled/i.test(String(r["Stato Attivita"] ?? ""))) continue;
    const k = rowKey(job, r["Codice task"], r["Numero riga commessa"]), h = qty(r["Ore Loggate"] ?? r.Ore);
    if (otherKeys.has(k)) continue;
    if (!budgets.has(k)) {
      if (h > 0) { unmatched++; uncertainJobs.add(job); }
      continue;
    }
    add(day <= today ? logged : reserved, k, h);
    if (day <= today) add(confirmed, k, Math.min(h, qty(r["Ore Confermate"])));
  }
  for (const task of tasks) {
    if (isLeaveTask(task) || task.status === "done") continue;
    if (task.navTask && task.navRow && otherKeys.has(rowKey(task.commessa, task.navTask, task.navRow))) continue;
    const matches = byDescription.get(code(task.commessa) + "|" + desc(task.description));
    const explicit = rowKey(task.commessa, task.navTask, task.navRow);
    const k = task.navTask && task.navRow ? (budgets.has(explicit) ? explicit : undefined)
      : matches?.length === 1 ? matches[0] : undefined;
    const remaining = reconciliation.tasks.get(task.id)?.remaining;
    if (!k) {
      if (remaining && [...remaining].some(([day, h]) => day >= today && h > 0.00001)) uncertainJobs.add(code(task.commessa));
      continue;
    }
    if (!remaining) continue;
    for (const [day, h] of remaining) if (day >= today) add(reserved, k, h);
  }
  const records = [...budgets.values()].map(job => {
    const zdtLogged = logged.get(job.key) ?? 0;
    const confirmedHours = confirmed.get(job.key) ?? 0;
    const l = Math.min(job.navLogged ?? zdtLogged, confirmedHours), r = reserved.get(job.key) ?? 0, s = settings[job.key];
    const remaining = s?.remainingHours !== undefined && Number.isFinite(s.remainingHours)
      ? Math.max(0, s.remainingHours - Math.max(0, l - (s.estimatedAtLogged ?? l))) : Math.max(0, job.sold - l);
    return { job, logged: l, zdtLogged, confirmed: confirmedHours, fullyConfirmed: job.sold > 0 && l >= job.sold - 0.00001,
      reserved: r, remaining, toPlan: Math.max(0, remaining - r) };
  });
  return { records, unmatched, uncertainJobs };
}
