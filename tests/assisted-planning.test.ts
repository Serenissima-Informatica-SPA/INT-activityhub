import assert from "node:assert/strict";
import { capacitySummary, earliestStart, planningHorizon, planningRecords, resourceLoad, simulatePlan } from "../src/apptask/lib/assistedPlanning";
import type { Reconciliation } from "../src/apptask/lib/zdtReconciliation";
import type { Task } from "../src/apptask/types";

const task: Task = { id: "t", commessa: "J", description: "A", client: "C", hours: 8,
  assigneeId: "m", startDate: "2027-01-04", endDate: "2027-01-04", status: "todo" };
const rec: Reconciliation = {
  entries: [{ memberId: "m", job: "J", description: "A", day: "2027-01-04", hours: 4, confirmed: 4, task: "", plan: "", owner: "t" }],
  tasks: new Map([["t", { status: "changed", matched: 4, confirmed: 4,
    remaining: new Map([["2027-01-04", 4]]), zdtDays: new Map([["2027-01-04", 4]]) }]]),
  unresolvedResources: 0, unclassifiedScope: 0
};
const load = resourceLoad("m", [task], rec, "2027-01-04", "2027-01-08");
assert.equal(load.get("2027-01-04"), 8);
const sim = simulatePlan(12, "2027-01-04", "2027-01-05", load);
assert.deepEqual(sim.allocations, [{ day: "2027-01-05", hours: 8 }, { day: "2027-01-07", hours: 4 }]);
assert.equal(sim.late, true);
assert.equal(earliestStart("2027-01-04", { dependency: "Go live" }), null);
assert.equal(earliestStart("2027-01-04", { goLive: "2027-01-05", lagDays: 1 }), "2027-01-07");
assert.equal(planningHorizon("2027-01-04", "2030-01-01"), 0);
assert.equal(capacitySummary("2027-01-04", "2027-01-08", load).months.get("2027-01")?.free, 24);
const budgets = new Map([["J", { jobNo: "J", customer: "C", description: "A", division: "", sold: 24, logged: 0, invoiced: 0 }]]);
const rows = [{ "Codice commessa": "J", Data: "2027-01-04", "Ore Loggate": 4 }];
const result = planningRecords(budgets, rows, [task], rec, "2027-01-04", {});
assert.equal(result[0].toPlan, 16);
assert.equal(planningRecords(budgets, rows, [task], rec, "2027-01-04", { J: { remainingHours: 20 } })[0].toPlan, 16);
console.log("Assisted planning tests passed");
