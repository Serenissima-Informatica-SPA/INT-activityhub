import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import HubNavigation from "../src/HubNavigation";
import WeeklyCapacityView from "../src/apptask/WeeklyCapacityView";
import { reconcileZdt } from "../src/apptask/lib/zdtReconciliation";
import type { Member, Task } from "../src/apptask/types";

test("manifest installabile nel sottopercorso GitHub Pages; icone corrette", () => {
  const manifest = JSON.parse(readFileSync("public/manifest.webmanifest", "utf8"));
  const base = "https://example.github.io/INT-activityhub/manifest.webmanifest";
  assert.equal(new URL(manifest.start_url, base).pathname, "/INT-activityhub/");
  assert.equal(new URL(manifest.scope, base).pathname, "/INT-activityhub/");
  assert.equal(manifest.display, "standalone");
  assert.ok(manifest.icons.some((i: { sizes: string; purpose: string }) => i.sizes === "192x192" && i.purpose === "any"));
  assert.ok(manifest.icons.some((i: { sizes: string; purpose: string }) => i.sizes === "512x512" && i.purpose === "maskable"));
  for (const icon of manifest.icons) {
    const data = readFileSync("public/" + icon.src);
    assert.equal(data.subarray(1, 4).toString(), "PNG");
    const [w, h] = icon.sizes.split("x").map(Number);
    assert.equal(data.readUInt32BE(16), w);
    assert.equal(data.readUInt32BE(20), h);
  }
  const html = readFileSync("index.html", "utf8");
  assert.match(html, /rel="manifest" href="%BASE_URL%manifest.webmanifest"/);
  assert.match(html, /rel="apple-touch-icon"/);
});

test("menu mobile e desktop rispettano le pagine autorizzate", () => {
  const items = [{ id: "activity-calendar", label: "Monitor risorse" }, { id: "group-analysis", label: "Monitor gruppi" }];
  const output = renderToStaticMarkup(React.createElement(HubNavigation, { items, page: "activity-calendar", onNavigate: () => {} }));
  assert.match(output, /hub-desktop-nav/);
  assert.match(output, /hub-mobile-nav/);
  assert.match(output, /Monitor gruppi/);
  assert.doesNotMatch(output, /AppTask|Todo/);
  assert.match(output, /aria-expanded="false"/);
});

test("agenda settimanale mobile mostra le ore ZDT (12 h, non 8 h AppTask)", () => {
  const member: Member = { id: "m1", name: "Risorsa Fittizia", group: "bi" };
  const task: Task = { id: "t1", commessa: "TEST-001", description: "Analisi", client: "Test", hours: 8,
    assigneeId: member.id, startDate: "2027-01-07", endDate: "2027-01-07", status: "todo" };
  const result = reconcileZdt([task], [member], [{ Componente: member.name, Data: "2027-01-07",
    "Codice commessa": task.commessa, "Dettaglio attività": task.description, "Ore Loggate": 12, "Ore Confermate": 0 }]);
  const html = renderToStaticMarkup(React.createElement(WeeklyCapacityView, { members: [member], tasks: [task],
    result, monday: "2027-01-04", today: "2026-12-29", ready: true, catalog: null, onTask: () => {}, onZdt: () => {} }));
  const agenda = html.slice(html.indexOf("week-mobile-list"), html.indexOf("week-legend"));
  assert.match(agenda, /12 h lavoro/);
  assert.match(agenda, /4 h oltre capacità/);
  assert.match(agenda, /TEST-001/);
  assert.match(agenda, /Analisi/);
  assert.doesNotMatch(agenda, /Proposta AppTask/);
});
