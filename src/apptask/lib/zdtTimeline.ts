import type { Reconciliation } from "./zdtReconciliation";
import type { Task } from "../types";
import { getTaskHoursInRange, isLeaveTask, isScheduled, parseDate } from "./planning";

export type ZdtDisplayItem = {
  id: string; memberId: string; job: string; description: string; day: string;
  hours: number; confirmed: number; owner?: string; state: "planned" | "confirmed" | "unconfirmed";
};
export type ZdtBar = {
  id: string; first: number; last: number; lane: number; items: ZdtDisplayItem[];
};
export const zdtStateLabel = { planned: "Pianificata ZDT", confirmed: "Confermata ZDT", unconfirmed: "Da confermare ZDT" };
export const zdtStyle = {
  planned: { bg: "#dce9ff", fg: "#174a91", border: "#8cb2ef" },
  confirmed: { bg: "#d8efe3", fg: "#12603d", border: "#86c6a5" },
  unconfirmed: { bg: "#fff0d6", fg: "#855000", border: "#e5ba72" }
};

export function zdtDisplayItems(result: Reconciliation, ids: Set<string>, start: string, end: string, today: string): ZdtDisplayItem[] {
  const grouped = new Map<string, ZdtDisplayItem>();
  for (const e of result.entries) {
    if (!ids.has(e.memberId) || e.day < start || e.day > end) continue;
    const state = e.day > today ? "planned" : e.confirmed >= e.hours - 0.00001 ? "confirmed" : "unconfirmed";
    const id = JSON.stringify([e.memberId, e.job, e.description, e.owner ?? "", e.day, state]);
    const previous = grouped.get(id);
    if (previous) { previous.hours += e.hours; previous.confirmed += e.confirmed; }
    else grouped.set(id, { ...e, id, state });
  }
  return [...grouped.values()].sort((a, b) => a.day.localeCompare(b.day) || a.job.localeCompare(b.job));
}

export function zdtTimelineBars(items: ZdtDisplayItem[], dayKeys: string[], compact = true): Map<string, ZdtBar[]> {
  const index = new Map(dayKeys.map((day, i) => [day, i]));
  const series = new Map<string, ZdtDisplayItem[]>();
  for (const item of items) {
    if (!index.has(item.day)) continue;
    const key = JSON.stringify(compact ? [item.memberId, item.job || item.description, item.state]
      : [item.memberId, item.job, item.description, item.owner ?? "", item.state]);
    if (!series.has(key)) series.set(key, []);
    series.get(key)!.push(item);
  }
  const byMember = new Map<string, ZdtBar[]>();
  for (const list of series.values()) {
    list.sort((a, b) => index.get(a.day)! - index.get(b.day)!);
    let bar: ZdtBar | undefined;
    for (const item of list) {
      const i = index.get(item.day)!;
      if (!bar || i > bar.last + 1) {
        bar = { id: item.id, first: i, last: i, lane: 0, items: [] };
        if (!byMember.has(item.memberId)) byMember.set(item.memberId, []);
        byMember.get(item.memberId)!.push(bar);
      }
      bar.last = i;
      bar.items.push(item);
    }
  }
  return byMember;
}

export function dailyReconciledLoad(result: Reconciliation, tasks: Task[], ids: Set<string>, start: string, end: string, days: string[]) {
  const load = new Map<string, number>();
  const leave = new Map<string, number>();
  const add = (map: Map<string, number>, member: string, day: string, hours: number) => {
    const key = member + "|" + day;
    map.set(key, (map.get(key) ?? 0) + hours);
  };
  for (const e of result.entries) if (ids.has(e.memberId) && e.day >= start && e.day <= end) add(load, e.memberId, e.day, e.hours);
  for (const task of tasks) {
    if (!task.assigneeId || !ids.has(task.assigneeId)) continue;
    if (isLeaveTask(task) && isScheduled(task)) {
      for (const day of days) {
        const date = parseDate(day);
        const h = getTaskHoursInRange(task, date, date);
        if (h > 0) add(leave, task.assigneeId, day, h);
      }
    } else {
      for (const [day, h] of result.tasks.get(task.id)?.remaining ?? []) {
        if (day >= start && day <= end) add(load, task.assigneeId, day, h);
      }
    }
  }
  return { load, leave };
}
