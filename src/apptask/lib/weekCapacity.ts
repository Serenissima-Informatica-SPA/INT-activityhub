import type { Task } from "../types";
import type { Reconciliation } from "./zdtReconciliation";
import { zdtDisplayItems, type ZdtDisplayItem } from "./zdtTimeline";
import { addDays, formatDate, getTaskHoursInRange, HOURS_PER_DAY, isLeaveTask, isScheduled, isWorkingDay, parseDate } from "./planning";

export type WeekSegment = {
  id: string; kind: "confirmed" | "unconfirmed" | "planned" | "proposal" | "leave";
  hours: number; job: string; description: string; taskId?: string; zdt?: ZdtDisplayItem;
};
export type CapacityDay = {
  day: string; segments: WeekSegment[]; capacity: number; work: number; leave: number; free: number; over: number;
};
export function weekMonday(day: string): string {
  return addDays(day, -((parseDate(day).getDay() + 6) % 7));
}
export function weekDays(monday: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}
export function buildCapacityWeek(result: Reconciliation, tasks: Task[], memberId: string, monday: string, today: string, zdtReady: boolean): CapacityDay[] {
  const days = weekDays(monday);
  const zdt = zdtReady ? zdtDisplayItems(result, new Set([memberId]), days[0], days[6], today) : [];
  return days.map(day => {
    const date = parseDate(day);
    const segments: WeekSegment[] = zdt.filter(e => e.day === day).map(e => ({
      id: e.id, kind: e.state, hours: e.hours, job: e.job, description: e.description, zdt: e
    }));
    for (const t of tasks) {
      if (t.assigneeId !== memberId || !isScheduled(t)) continue;
      const hours = isLeaveTask(t) || !zdtReady
        ? getTaskHoursInRange(t, date, date)
        : result.tasks.get(t.id)?.remaining.get(day) ?? 0;
      if (hours <= 0.00001) continue;
      segments.push({ id: t.id + "|" + day, kind: isLeaveTask(t) ? "leave" : "proposal",
        hours, job: t.commessa, description: t.description, taskId: t.id });
    }
    const order = { confirmed: 0, unconfirmed: 1, planned: 2, proposal: 3, leave: 4 };
    segments.sort((a, b) => order[a.kind] - order[b.kind] || a.job.localeCompare(b.job));
    const leave = segments.filter(s => s.kind === "leave").reduce((n, s) => n + s.hours, 0);
    const work = segments.filter(s => s.kind !== "leave").reduce((n, s) => n + s.hours, 0);
    const capacity = isWorkingDay(date) ? HOURS_PER_DAY : 0;
    return { day, segments, capacity, work, leave, free: Math.max(0, capacity - work - leave), over: Math.max(0, work + leave - capacity) };
  });
}
export const defaultWeek = () => weekMonday(formatDate(new Date()));
