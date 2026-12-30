import assert from "node:assert/strict";
import { buildRowBudgets, eligibleJob, existingPlanningJobs, memberInPlanningGroup, rowPlanningRecords } from "../src/apptask/lib/rowPlanning";
import type { Reconciliation } from "../src/apptask/lib/zdtReconciliation";
const row = (JobNo: string, JobPlanNo: string, resource: string, Quantity: number) => ({
  JobNo, JobTaskNo: "200", JobPlanNo, "Resource No": resource, Quantity,
  "Customer Name": "Cliente", "Plan Description": "Attività " + JobPlanNo
});
assert.equal(eligibleJob("COIG26001"), false);
assert.equal(eligibleJob("CO2400123"), false);
assert.equal(eligibleJob("CO2500123"), true);
assert.equal(eligibleJob("CO2600123"), true);
assert.equal(eligibleJob("COAS262429"), false);
const { budgets, conflicts } = buildRowBudgets([
  row("CO2600123", "10000", "CGSSWPOW", 20), row("CO2600123", "20000", "CGSWCRM", 12),
  row("CO2600123", "10000", "CGSSWPOW", 20), row("CO2400123", "10000", "CGSSWPOW", 8),
  row("CO2600123", "30000", "CGSSWPOW", 4), row("CO2600123", "30000", "CGSWCRM", 4)
]);
assert.equal(budgets.size, 2); assert.equal(conflicts, 1);
const diagnostic = buildRowBudgets([row("CO26003154", "10000", "CGSSWPOW", 28)]);
assert.equal(diagnostic.diagnostics.get("CO26003154")?.groups.has("BI"), true);
assert.equal(diagnostic.diagnostics.get("CO26003154")?.groups.has("CRM"), false);
assert.equal(memberInPlanningGroup({ id: "m", name: "Maria Verzotto" }, "BI"), true);
assert.equal(memberInPlanningGroup({ id: "m", name: "Maria Verzotto" }, "CRM"), false);
assert.equal(memberInPlanningGroup({ id: "n", name: "Nicola Micheletto" }, "CRM"), true);
assert.equal(existingPlanningJobs([{ "Codice commessa": "CO2600123" }], []).has("CO2600123"), true);
assert.equal(existingPlanningJobs([], []).has("CO2600123"), false);
const rec: Reconciliation = { tasks: new Map(), entries: [], unresolvedResources: 0, unclassifiedScope: 0 };
const { records, unmatched } = rowPlanningRecords(budgets, [
  { "Codice commessa": "CO2600123", "Codice task": "200", "Numero riga commessa": "10000", Data: "2027-01-04", "Ore Loggate": 5, "Ore Confermate": 5 },
  { "Codice commessa": "CO2600123", "Codice task": "200", "Numero riga commessa": "20000", Data: "2027-01-06", "Ore Loggate": 3 },
  { "Codice commessa": "CO2600123", "Codice task": "200", Data: "2027-01-04", "Ore Loggate": 1 }
], [], rec, "2027-01-04", {});
assert.equal(records.find(r => r.job.group === "BI")?.toPlan, 15);
assert.equal(records.find(r => r.job.group === "CRM")?.toPlan, 9);
assert.equal(unmatched, 1);
const checked = rowPlanningRecords(budgets, [
  { "Codice commessa": "CO2600123", "Codice task": "200", "Numero riga commessa": "40000", Data: "2027-01-04", "Ore Loggate": 2 }
], [], rec, "2027-01-04", {}, new Set(["CO2600123|200|40000"]));
assert.equal(checked.uncertainJobs.size, 0);
assert.equal(checked.unmatched, 0);
const hotel = buildRowBudgets([{ ...row("CO26003154", "10000", "CGSSWPOW", 28), JobTaskNo: "500", "Ore Loggate": 0 }]);
const hotelRecords = rowPlanningRecords(hotel.budgets, [{ "Codice commessa": "CO26003154", "Codice task": "500",
  "Numero riga commessa": "10000", Data: "2026-12-01", "Ore Loggate": 28 }], [], rec, "2026-12-30", {});
assert.equal(hotelRecords.records[0].logged, 0);
assert.equal(hotelRecords.records[0].zdtLogged, 28);
assert.equal(hotelRecords.records[0].toPlan, 28);
const transfer = buildRowBudgets([
  { ...row("CO26003154", "10000", "CGSSWPOW", 28), JobTaskNo: "500" },
  { ...row("CO26003154", "20000", "CGSSWPOW", 8), JobTaskNo: "500", "Plan Description": "TRASFERTA 390 A/R" }
]);
assert.equal(transfer.budgets.size, 1);
assert.equal(transfer.otherKeys.has("CO26003154|500|20000"), true);
const transferRecords = rowPlanningRecords(transfer.budgets, [{ "Codice commessa": "CO26003154", "Codice task": "500",
  "Numero riga commessa": "20000", Data: "2026-12-01", "Ore Loggate": 8 }], [], rec, "2026-12-30", {}, transfer.otherKeys);
assert.equal(transferRecords.unmatched, 0);
const completeBudget = buildRowBudgets([{ ...row("CO26003154", "10000", "CGSSWPOW", 28), JobTaskNo: "500", "Ore Loggate": 28 }]);
const zdtLine = { "Codice commessa": "CO26003154", "Codice task": "500", "Numero riga commessa": "10000", Data: "2026-12-01", "Ore Loggate": 28 };
const plannedOnly = rowPlanningRecords(completeBudget.budgets, [{ ...zdtLine, "Ore Confermate": 0 }], [], rec, "2026-12-30", {}).records[0];
assert.equal(plannedOnly.fullyConfirmed, false);
assert.equal(plannedOnly.toPlan, 28);
const confirmedAll = rowPlanningRecords(completeBudget.budgets, [{ ...zdtLine, "Ore Confermate": 28 }], [], rec, "2026-12-30", {}).records[0];
assert.equal(confirmedAll.fullyConfirmed, true);
assert.equal(confirmedAll.toPlan, 0);
const futureOnly = rowPlanningRecords(completeBudget.budgets, [{ ...zdtLine, Data: "2027-01-04", "Ore Confermate": 28 }], [], rec, "2026-12-30", {}).records[0];
assert.equal(futureOnly.fullyConfirmed, false);
assert.equal(futureOnly.reserved, 28);
console.log("Row planning tests passed");
