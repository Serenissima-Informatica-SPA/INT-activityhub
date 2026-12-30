import type { Task } from "../types";
import type { JobBudget } from "./jobBudgets";
import type { Reconciliation } from "./zdtReconciliation";
import { addDays, diffDays, formatDate, getTaskHoursInRange, HOURS_PER_DAY, isLeaveTask, isScheduled, isWorkingDay, parseDate } from "./planning";

export type PlanningSettings = {
  memberId?: string;
  description?: string;
  remainingHours?: number;
  estimatedAtLogged?: number;
  dueDate?: string;
  dependency?: string;
  goLive?: string;
  lagDays?: number;
  notes?: string;
};
export type PlanningRecord = { job: JobBudget; logged: number; reserved: number; remaining: number; toPlan: number };
export type Allocation = { day: string; hours: number };
export type Simulation = { allocations: Allocation[]; start?: string; finish?: string; unallocated: number; late: boolean; blocked: boolean };
const EPS = 0.00001;
const number = (v: unknown) => {
  const n = Number(String(v ?? "").replace(",", "."));
  return Number.isFinite(n) ? Math.max(0, n) : 0;
};
const key = (v: unknown) => String(v ?? "").trim().toUpperCase();
function dateKey(v: unknown) {
  const s = String(v ?? "").trim();
  const iso = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (iso) return `${iso[1]}-${iso[2].padStart(2, "0")}-${iso[3].padStart(2, "0")}`;
  const local = s.match(/^(\d{1,2})[/.](\d{1,2})[/.](\d{4})/);
  return local ? `${local[3]}-${local[2].padStart(2, "0")}-${local[1].padStart(2, "0")}` : "";
}

// ZDT is the source of logged hours. Future ZDT entries and the unconsumed
// portion of AppTask proposals reserve work once, using the calendar reconciliation.
export function planningRecords(budgets: Map<string, JobBudget>, rows: Record<string, unknown>[],
  tasks: Task[], reconciliation: Reconciliation, today: string, settings: Record<string, PlanningSettings>): PlanningRecord[] {
  const logged = new Map<string, number>(), reserved = new Map<string, number>();
  const add = (map: Map<string, number>, job: string, h: number) => map.set(job, (map.get(job) ?? 0) + h);
  for (const row of rows) {
    const job = key(row["Codice commessa"]), day = dateKey(row.Data);
    const status = String(row["Stato Attivita"] ?? "").toLowerCase();
    if (!job || !day || /annullat|cancellat|cancelled|canceled/.test(status) || job === "FERIE") continue;
    const h = number(row["Ore Loggate"] ?? row.Ore);
    if (day <= today) add(logged, job, h);
    else add(reserved, job, h);
  }
  for (const task of tasks) {
    if (isLeaveTask(task) || task.status === "done") continue;
    const job = key(task.commessa);
    const remaining = reconciliation.tasks.get(task.id)?.remaining;
    if (!remaining) continue;
    for (const [day, h] of remaining) if (day >= today) add(reserved, job, h);
  }
  return [...budgets].map(([jobNo, job]) => {
    const l = logged.get(jobNo) ?? 0, r = reserved.get(jobNo) ?? 0;
    const config = settings[jobNo];
    const manual = config?.remainingHours;
    const consumed = Math.max(0, l - (config?.estimatedAtLogged ?? l));
    const remaining = manual !== undefined && Number.isFinite(manual) ? Math.max(0, manual - consumed) : Math.max(0, job.sold - l);
    return { job, logged: l, reserved: r, remaining, toPlan: Math.max(0, remaining - r) };
  });
}

export function resourceLoad(memberId: string, tasks: Task[], reconciliation: Reconciliation,
  start: string, end: string): Map<string, number> {
  const load = new Map<string, number>();
  const add = (day: string, h: number) => {
    if (day >= start && day <= end) load.set(day, (load.get(day) ?? 0) + h);
  };
  for (const e of reconciliation.entries) if (e.memberId === memberId) add(e.day, e.hours);
  for (const task of tasks) {
    if (task.assigneeId !== memberId || !isScheduled(task)) continue;
    if (isLeaveTask(task)) {
      const first = task.startDate > start ? task.startDate : start;
      const last = task.endDate < end ? task.endDate : end;
      for (let d = first, guard = 0; d <= last && guard < 740; d = addDays(d, 1), guard++)
        add(d, getTaskHoursInRange(task, parseDate(d), parseDate(d)));
    } else for (const [day, h] of reconciliation.tasks.get(task.id)?.remaining ?? []) add(day, h);
  }
  return load;
}

export function simulatePlan(hours: number, earliest: string, due: string | undefined, load: Map<string, number>,
  horizonDays = 730): Simulation {
  let left = Math.max(0, hours);
  const allocations: Allocation[] = [];
  if (!earliest) return { allocations, unallocated: left, late: false, blocked: true };
  for (let d = earliest, i = 0; left > EPS && i < horizonDays; d = addDays(d, 1), i++) {
    if (!isWorkingDay(parseDate(d))) continue;
    const free = Math.max(0, HOURS_PER_DAY - (load.get(d) ?? 0));
    const h = Math.min(free, left);
    if (h > EPS) { allocations.push({ day: d, hours: h }); left -= h; }
  }
  const start = allocations[0]?.day, finish = allocations[allocations.length - 1]?.day;
  return { allocations, start, finish, unallocated: Math.max(0, left), late: !!due && (!!finish && finish > due || left > EPS), blocked: left > EPS };
}

export function earliestStart(today: string, settings: PlanningSettings): string | null {
  if (settings.dependency?.trim() && !settings.goLive) return null;
  if (!settings.goLive) return today;
  let day = settings.goLive;
  const lag = Math.max(0, Math.min(365, Math.floor(settings.lagDays ?? 0)));
  for (let n = 0, guard = 0; n < lag && guard < 740; guard++) {
    day = addDays(day, 1);
    if (isWorkingDay(parseDate(day))) n++;
  }
  return day > today ? day : today;
}
export const planningToday = () => formatDate(new Date());

export function capacitySummary(start: string, end: string, load: Map<string, number>) {
  const months = new Map<string, { capacity: number; occupied: number; free: number; over: number }>();
  const weeks = new Map<string, { capacity: number; occupied: number; free: number; over: number }>();
  const empty = () => ({ capacity: 0, occupied: 0, free: 0, over: 0 });
  for (let d = start, n = 0; d <= end && n < 740; d = addDays(d, 1), n++) {
    const date = parseDate(d), cap = isWorkingDay(date) ? HOURS_PER_DAY : 0, used = load.get(d) ?? 0;
    const monday = addDays(d, -((date.getDay() + 6) % 7));
    for (const [map, k] of [[months, d.slice(0, 7)], [weeks, monday]] as const) {
      const v = map.get(k) ?? empty();
      v.capacity += cap; v.occupied += used; v.free += Math.max(0, cap - used); v.over += Math.max(0, used - cap);
      map.set(k, v);
    }
  }
  return { months, weeks };
}

export function planningHorizon(today: string, start: string) {
  return Math.max(0, 730 - Math.max(0, diffDays(today, start)));
}
