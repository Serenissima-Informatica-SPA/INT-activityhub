import { test } from "node:test";
import assert from "node:assert/strict";
import type { Member, Task } from "../src/apptask/types";
import { computeJobPlanning, type JobBudget } from "../src/apptask/lib/jobPlanning";
import { reconcileZdt } from "../src/apptask/lib/zdtReconciliation";
import { buildCapacityWeek } from "../src/apptask/lib/weekCapacity";

const today = new Date(2026, 11, 29);
const todayKey = "2026-12-29";
const job = "TEST-001";
const member: Member = { id: "m1", name: "Risorsa Fittizia", group: "bi" };
const budget: JobBudget = { jobNo: job, customer: "Test", description: "Test", division: "BI", sold: 100, logged: 30, invoiced: 0 };
const budgets = new Map([[job, budget]]);
const proposal = (overrides: Partial<Task> = {}): Task => ({
  id: "t1", commessa: job, description: "Analisi", client: "Test", hours: 8,
  assigneeId: member.id, startDate: "2027-01-07", endDate: "2027-01-07", status: "todo", ...overrides
});
const row = (hours: number, day = "2027-01-07", description = "Analisi", jobNo = job) => ({
  Componente: member.name, Data: day, "Codice commessa": jobNo, "Dettaglio attività": description,
  "Ore Loggate": hours, "Ore Confermate": 0
});
function calculate(tasks: Task[], rows: ReturnType<typeof row>[], expectedOpen: number, expectedAvailable = 70 - expectedOpen) {
  const rec = reconcileZdt(tasks, [member], rows);
  const plan = computeJobPlanning(budgets, tasks, today, rec).get(job)!;
  assert.equal(plan.plannedOpen, expectedOpen);
  assert.equal(plan.available, expectedAvailable);
  return { rec, plan };
}

test("8 h proposte e 8 h collegate: conteggio unico", () => {
  const { rec, plan } = calculate([proposal()], [row(8)], 8);
  assert.equal(rec.entries[0].owner, "t1");
  assert.equal(plan.plannedTotal, 8);
});
test("8 h proposte e 12 h ZDT: budget = 58, coerente con la settimana", () => {
  const tasks = [proposal()];
  const { rec, plan } = calculate(tasks, [row(12)], 12, 58);
  const week = buildCapacityWeek(rec, tasks, member.id, "2027-01-04", todayKey, true);
  assert.equal(week.reduce((sum, day) => sum + day.work, 0), 12);
  assert.equal(plan.plannedTotal, 12);
});
test("riconciliazione parziale: 4 h ZDT + 4 h residuo", () => {
  const { rec } = calculate([proposal()], [row(4)], 8);
  assert.equal(rec.tasks.get("t1")!.remaining.get("2027-01-07"), 4);
});
test("proposta passata spostata da ZDT a dopo il cutoff", () => {
  const { rec } = calculate([proposal({startDate: "2026-12-28", endDate: "2026-12-28"})], [row(8, "2027-01-04")], 8);
  assert.equal(rec.entries[0].owner, "t1");
});
test("proposta futura anticipata a prima del cutoff: ore già nel consuntivo", () => {
  const { rec, plan } = calculate([proposal({startDate: "2027-01-04", endDate: "2027-01-04"})], [row(8, "2026-12-28")], 0);
  assert.equal(rec.entries[0].owner, "t1");
  assert.equal(plan.plannedTotal, 8);
});
test("attività indipendente senza associazione si aggiunge una sola volta", () => {
  const { rec } = calculate([proposal()], [row(8), row(4, "2027-01-07", "Formazione")], 12);
  assert.equal(rec.entries[1].owner, undefined);
});
test("proposta non calendarizzata e non assegnata rimane aperta", () => {
  calculate([proposal({startDate: undefined, endDate: undefined, assigneeId: undefined, hours: 6})], [row(12)], 18);
});
test("task senza risorsa in calendario non sparisce dalla stima", () => {
  calculate([proposal({assigneeId: undefined})], [], 8);
});
test("task completato non aggiunge residuo; ZDT futuro rimane autorevole", () => {
  calculate([proposal({status: "done"})], [row(4)], 4);
});
test("ZDT non disponibile: conserva il calcolo AppTask", () => {
  const plan = computeJobPlanning(budgets, [proposal()], today).get(job)!;
  assert.equal(plan.plannedOpen, 8);
  assert.equal(plan.available, 62);
});
test("ore ZDT di oggi escluse dall'aperto, come nel cutoff preesistente", () => {
  const tasks = [proposal({startDate: todayKey, endDate: todayKey})];
  const { plan } = calculate(tasks, [row(8, todayKey)], 0);
  assert.equal(plan.plannedTotal, 8);
});
test("ZDT futuro da solo segnala il superamento del venduto", () => {
  const { plan } = calculate([], [row(80)], 80, -10);
  assert.equal(plan.over, true);
});
test("ferie e commesse non presenti nel budget non concorrono", () => {
  calculate([proposal(), proposal({id: "ferie", commessa: "FERIE"}), proposal({id: "other", commessa: "ALTRO"})], [row(8), row(40, "2027-01-07", "Altro", "ALTRO")], 8);
});
test("abbinamento ambiguo: nessuna proposta viene assorbita silenziosamente", () => {
  const tasks = [proposal(), proposal({id: "t2"})];
  const { rec } = calculate(tasks, [row(8)], 24);
  assert.equal(rec.entries[0].owner, undefined);
  assert.equal(rec.tasks.get("t1")!.status, "review");
  assert.equal(rec.tasks.get("t2")!.status, "review");
});
