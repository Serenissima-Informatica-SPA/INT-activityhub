import type { Member, Task } from "../types";
import { TEAM_MEMBERS, canonicalTeamNameKey, teamGroupForName, resolveTeamMemberName } from "../../teamMembers";
import type { CatalogJob } from "./sharedJobCatalog";
import { activityResourceScope, isMariaVerzotto } from "./activityScope";
import { addDays, formatDate, getHoursPerDay, isLeaveTask, isScheduled, isWorkingDay, parseDate } from "./planning";

type Row = Record<string, unknown>;
export type ReconciliationStatus = "pending" | "aligned" | "changed" | "confirmed" | "review";
export type TaskReconciliation = {
  status: ReconciliationStatus;
  matched: number;
  confirmed: number;
  remaining: Map<string, number>;
  zdtDays: Map<string, number>;
};
export type ZdtEntry = { memberId: string; job: string; description: string; day: string; hours: number; confirmed: number; task: string; plan: string; owner?: string };
export type Reconciliation = { tasks: Map<string, TaskReconciliation>; entries: ZdtEntry[]; unresolvedResources: number; unclassifiedScope: number };

const normalize = (v: unknown) => String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  .toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const nameKey = canonicalTeamNameKey;
const jobKey = (v: unknown) => String(v ?? "").trim().toUpperCase();
const lineCode = (v: unknown) => jobKey(v).replace(/^(\d+)\.0+$/, "$1");
function hours(v: unknown): number {
  if (typeof v === "number") return Number.isFinite(v) ? Math.max(0, v) : 0;
  const raw = String(v ?? "").trim().replace(",", ".");
  const time = raw.match(/^(\d+):([0-5]\d)(?::([0-5]\d))?$/);
  if (time) return Number(time[1]) + Number(time[2]) / 60 + Number(time[3] || 0) / 3600;
  const n = Number(raw);
  return Number.isFinite(n) ? Math.max(0, n) : 0;
}
function dayKey(v: unknown): string {
  const raw = String(v ?? "").trim();
  const iso = raw.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (iso) return iso[1] + "-" + iso[2].padStart(2, "0") + "-" + iso[3].padStart(2, "0");
  const local = raw.match(/^(\d{1,2})[/.](\d{1,2})[/.](\d{4})/);
  return local ? local[3] + "-" + local[2].padStart(2, "0") + "-" + local[1].padStart(2, "0") : "";
}
function taskDays(task: Task): Map<string, number> {
  const days = new Map<string, number>();
  if (!isScheduled(task)) return days;
  const perDay = getHoursPerDay(task);
  const start = task.startDate, end = task.endDate;
  const hasWorkdays = (() => {
    for (let d = start, n = 0; d <= end && n < 3660; d = addDays(d, 1), n++) if (isWorkingDay(parseDate(d))) return true;
    return false;
  })();
  for (let d = start, n = 0; d <= end && n < 3660; d = addDays(d, 1), n++) {
    if (!hasWorkdays || isWorkingDay(parseDate(d))) days.set(d, perDay);
  }
  return days;
}
function descriptionsMatch(task: Task, description: string): boolean {
  const a = normalize(task.description);
  if (!a) return false;
  return description.split(/[·|]/).some(part => normalize(part) === a) || normalize(description) === a;
}

// Only an exact resource/job/activity match may consume a proposal. Ambiguous
// candidates remain visible for review and never silently merge.
export function reconcileZdt(tasks: Task[], members: Member[], rows: Row[], catalog?: Map<string, CatalogJob> | null): Reconciliation {
  const byName = new Map<string, string[]>();
  const scopedMemberIds = new Set(members.filter(isMariaVerzotto).map(m => m.id));
  let unclassifiedScope = 0;
  for (const member of members) {
    const group = member.group === "bi" ? "BI" : member.group === "crm" ? "CRM" : undefined;
    const resolved = resolveTeamMemberName(member.name, group);
    const key = nameKey(resolved ?? member.name);
    const aliases = new Set([key, nameKey(member.name)]);
    const knownGroup = teamGroupForName(member.name);
    const roster = knownGroup === "BI" ? TEAM_MEMBERS.BI : knownGroup === "CRM" ? TEAM_MEMBERS.CRM
      : member.group === "bi" ? TEAM_MEMBERS.BI : member.group === "crm" ? TEAM_MEMBERS.CRM : [];
    const possible = roster.filter(name => nameKey(name) === key ||
      (key && !key.includes(" ") && nameKey(name).split(" ").includes(key)));
    if (possible.length === 1) aliases.add(nameKey(possible[0]));
    for (const alias of aliases) {
      if (alias) byName.set(alias, [...(byName.get(alias) ?? []), member.id]);
    }
  }
  const entries: ZdtEntry[] = [];
  const unknown = new Set<string>();
  const canceled = new Set(["cancellata", "canceled", "cancelled", "annullata"]);
  for (const row of rows) {
    if (canceled.has(normalize(row["Stato Attivita"]))) continue;
    if (jobKey(row["Codice commessa"]) === "FERIE" || normalize(row["Tipo attività"]) === "ferie") continue;
    const name = nameKey(row.Componente);
    const ids = byName.get(name);
    const day = dayKey(row.Data);
    const h = hours(row["Ore Loggate"] ?? row.Ore);
    if (!day || !h) continue;
    if (!ids || ids.length !== 1) { if (name) unknown.add(name); continue; }
    if (scopedMemberIds.has(ids[0])) {
      const scope = activityResourceScope(catalog, jobKey(row["Codice commessa"]),
        lineCode(row["Codice task"]), lineCode(row["Numero riga commessa"]), String(row["Dettaglio attività"] ?? ""));
      if (scope === "unknown") unclassifiedScope++;
      if (scope !== "bi") continue;
    }
    entries.push({ memberId: ids[0], job: jobKey(row["Codice commessa"]),
      description: String(row["Dettaglio attività"] ?? ""), day, hours: h,
      task: lineCode(row["Codice task"]), plan: lineCode(row["Numero riga commessa"]),
      confirmed: Math.min(h, hours(row["Ore Confermate"])) });
  }
  const eligible = tasks.filter(t => t.assigneeId && isScheduled(t) && !isLeaveTask(t));
  const byMemberJob = new Map<string, number[]>();
  entries.forEach((entry, i) => {
    const key = entry.memberId + "|" + entry.job;
    if (!byMemberJob.has(key)) byMemberJob.set(key, []);
    byMemberJob.get(key)!.push(i);
  });
  const candidates = new Map<string, number[]>();
  const owners = new Map<number, string[]>();
  const nearby = new Set<string>();
  for (const task of eligible) {
    const start = addDays(task.startDate!, -7), end = addDays(task.endDate!, 7);
    const job = jobKey(task.commessa);
    const navLines = catalog?.get(job)?.lines.filter(line => normalize(line.description) === normalize(task.description)) ?? [];
    const navKeys = new Set(navLines.filter(line => lineCode(line.task) && lineCode(line.row))
      .map(line => lineCode(line.task) + "|" + lineCode(line.row)));
    const navKey = task.navTask && task.navRow ? lineCode(task.navTask) + "|" + lineCode(task.navRow)
      : navKeys.size === 1 ? [...navKeys][0] : "";
    const hits: number[] = [];
    for (const i of byMemberJob.get(task.assigneeId + "|" + job) ?? []) {
      const entry = entries[i];
      if (!job || entry.day < start || entry.day > end) continue;
      nearby.add(task.id);
      if (entry.task && entry.plan && navKey) {
        if (entry.task + "|" + entry.plan !== navKey) continue;
      } else if (!descriptionsMatch(task, entry.description)) continue;
      hits.push(i);
      owners.set(i, [...(owners.get(i) ?? []), task.id]);
    }
    candidates.set(task.id, hits);
  }
  const result = new Map<string, TaskReconciliation>();
  for (const task of eligible) {
    const remaining = taskDays(task);
    const hits = candidates.get(task.id) ?? [];
    const ambiguous = hits.some(i => (owners.get(i)?.length ?? 0) !== 1);
    const zdtDays = new Map<string, number>();
    let matched = 0, confirmed = 0;
    if (!ambiguous) {
      for (const i of hits) {
        const entry = entries[i];
        entry.owner = task.id;
        zdtDays.set(entry.day, (zdtDays.get(entry.day) ?? 0) + entry.hours);
        matched += entry.hours;
        confirmed += entry.confirmed;
      }
    }
    const sameDays = [...zdtDays].every(([day, h]) => h <= (remaining.get(day) ?? 0) + 0.00001);
    // Consume on the same day first, then consume shifted hours from the
    // nearest proposed day. Each ZDT hour can be consumed only once.
    const shifted = new Map<string, number>();
    for (const [day, h] of zdtDays) {
      const used = Math.min(remaining.get(day) ?? 0, h);
      if (remaining.has(day)) remaining.set(day, (remaining.get(day) ?? 0) - used);
      if (h > used) shifted.set(day, h - used);
    }
    const pairs: { zdtDay: string; day: string; distance: number }[] = [];
    for (const zdtDay of shifted.keys()) {
      for (let offset = -7; offset <= 7; offset++) {
        const day = addDays(zdtDay, offset);
        if (remaining.has(day)) pairs.push({ zdtDay, day, distance: Math.abs(offset) });
      }
    }
    pairs.sort((a, b) => a.distance - b.distance || a.day.localeCompare(b.day));
    for (const { zdtDay, day } of pairs) {
      const used = Math.min(remaining.get(day) ?? 0, shifted.get(zdtDay) ?? 0);
      remaining.set(day, (remaining.get(day) ?? 0) - used);
      shifted.set(zdtDay, (shifted.get(zdtDay) ?? 0) - used);
    }
    const residual = [...remaining.values()].reduce((a, b) => a + b, 0);
    let status: ReconciliationStatus = "pending";
    if (ambiguous || (!hits.length && nearby.has(task.id))) status = "review";
    else if (matched > 0) {
      if (!sameDays || residual > 0.00001) status = "changed";
      else if (confirmed >= matched - 0.00001) status = "confirmed";
      else status = "aligned";
    }
    result.set(task.id, { status, matched, confirmed, remaining, zdtDays });
  }
  return { tasks: result, entries, unresolvedResources: unknown.size, unclassifiedScope };
}

export function reconciledHoursForMonth(result: Reconciliation, tasks: Task[], memberId: string, month: string): number {
  const zdt = result.entries.filter(e => e.memberId === memberId && e.day.startsWith(month)).reduce((n, e) => n + e.hours, 0);
  let pending = 0;
  for (const task of tasks) {
    if (task.assigneeId !== memberId) continue;
    for (const [day, h] of result.tasks.get(task.id)?.remaining ?? []) if (day.startsWith(month)) pending += h;
  }
  return zdt + pending;
}

export const reconciliationLabels: Record<ReconciliationStatus, string> = {
  pending: "Da inserire in ZDT", aligned: "Allineato a ZDT", changed: "Distribuzione o ore diverse",
  confirmed: "Confermato in ZDT", review: "Corrispondenza da verificare"
};
export const reconciliationColors: Record<ReconciliationStatus, string> = {
  pending: "#7448a8", aligned: "#2863b5", changed: "#a85a00", confirmed: "#0b7650", review: "#53606c"
};
export const currentDayKey = () => formatDate(new Date());
