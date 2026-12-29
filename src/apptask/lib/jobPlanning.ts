import type { Task } from "../types";
import { formatDate, getTaskHoursInRange, isLeaveTask, isScheduled, parseDate } from "./planning";
import type { Reconciliation } from "./zdtReconciliation";

/** Totali di una commessa dai dati di avanzamento (tutte le righe, escluse le trasferte). */
export type JobBudget = {
  jobNo: string;
  customer: string;
  description: string;
  division: string;
  sold: number;
  logged: number;
  invoiced: number;
};

export type JobPlanning = JobBudget & {
  plannedOpen: number; // ore ancora da svolgere: task non completati, dalla data di oggi in poi (le ore passate sono già nel loggato)
  plannedTotal: number;
  available: number; // venduto − loggato − pianificato aperto
  over: boolean;
};

export const normalizeJobNo = (value: string | undefined | null) => String(value || "").trim().toUpperCase();

export const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** Usa la stessa riconciliazione del calendario: ZDT + residuo della proposta. */
export function computeJobPlanning(
  budgets: Map<string, JobBudget> | null,
  tasks: Task[],
  today: Date = new Date(),
  reconciliation?: Reconciliation
): Map<string, JobPlanning> {
  const out = new Map<string, JobPlanning>();
  if (!budgets) return out;
  const from = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const todayKey = formatDate(today);
  const planned = new Map<string, { open: number; total: number }>();

  for (const t of tasks) {
    if (isLeaveTask(t)) continue;
    const key = normalizeJobNo(t.commessa);
    if (!key || !budgets.has(key)) continue;
    const p = planned.get(key) ?? { open: 0, total: 0 };

    const rec = reconciliation?.tasks.get(t.id);
    // Le ore coperte da ZDT sono già consumate dal residuo, anche se
    // spostate su un altro giorno. Non aggiungere di nuovo la proposta.
    if (rec) {
      for (const [day, hours] of rec.remaining) {
        p.total += hours;
        if (t.status !== "done" && day >= todayKey) p.open += hours;
      }
    } else {
      // Fallback (ZDT non disponibile), task senza risorsa o non schedulati.
      const h = num(t.hours);
      p.total += h;
      if (t.status !== "done") {
        if (!isScheduled(t)) p.open += h;
        else if (parseDate(t.endDate) >= from) p.open += getTaskHoursInRange(t, from, parseDate(t.endDate));
      }
    }
    planned.set(key, p);
  }

  for (const entry of reconciliation?.entries ?? []) {
    const key = normalizeJobNo(entry.job);
    if (!key || !budgets.has(key)) continue;
    const p = planned.get(key) ?? { open: 0, total: 0 };
    // Tutte le ore ZDT future, collegate o no, contribuiscono una sola volta.
    // Manteniamo il cutoff preesistente: le ore ZDT fino a oggi sono
    // considerate già comprese nel loggato NAV; non sono pianificato aperto.
    if (entry.day > todayKey) {
      p.open += entry.hours;
      p.total += entry.hours;
    } else if (entry.owner) {
      // Le ore collegate storiche fanno parte del totale riconciliato
      // della proposta, ma non devono diminuire di nuovo il disponibile.
      p.total += entry.hours;
    }
    planned.set(key, p);
  }

  for (const [key, p] of planned) {
    const b = budgets.get(key)!;
    const available = b.sold - b.logged - p.open;
    out.set(key, { ...b, plannedOpen: p.open, plannedTotal: p.total, available, over: b.sold > 0 && available < -0.01 });
  }
  return out;
}
