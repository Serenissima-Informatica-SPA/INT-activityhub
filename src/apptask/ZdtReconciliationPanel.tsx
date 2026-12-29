import { useMemo } from "react";
import type { Member, Task } from "./types";
import { reconciliationColors, reconciliationLabels, type Reconciliation } from "./lib/zdtReconciliation";
import { fmtNum, isLeaveTask, isScheduled } from "./lib/planning";

type Props = {
  result: Reconciliation; tasks: Task[]; members: Member[]; memberIds: Set<string>;
  start: string; end: string; state: "loading" | "ready" | "error";
  onRefresh: () => void; onSelect: (id: string) => void;
};

export default function ZdtReconciliationPanel({ result, tasks, members, memberIds, start, end, state, onRefresh, onSelect }: Props) {
  const names = useMemo(() => new Map(members.map(m => [m.id, m.name])), [members]);
  const proposals = tasks.filter(t => t.assigneeId && memberIds.has(t.assigneeId) && isScheduled(t)
    && !isLeaveTask(t) && t.startDate <= end && t.endDate >= start);
  const zdtOnly = useMemo(() => {
    const grouped = new Map<string, { member: string; job: string; description: string; day: string; hours: number; confirmed: number }>();
    for (const e of result.entries) {
      if (e.owner || !memberIds.has(e.memberId) || e.day < start || e.day > end) continue;
      const key = [e.memberId, e.job, e.description, e.day].join("|");
      const previous = grouped.get(key);
      if (previous) { previous.hours += e.hours; previous.confirmed += e.confirmed; }
      else grouped.set(key, { member: e.memberId, job: e.job, description: e.description, day: e.day, hours: e.hours, confirmed: e.confirmed });
    }
    return [...grouped.values()].sort((a, b) => a.day.localeCompare(b.day) || a.member.localeCompare(b.member));
  }, [result, memberIds, start, end]);
  return (
    <section className="ui-card ui-card-pad" style={{ display: "flex", flexDirection: "column", gap: 10 }} aria-label="Confronto AppTask e ZDT">
      <div className="ui-row" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
        <h2 className="ui-h2">Confronto con ZDT</h2>
        <button className="ui-btn sm" onClick={onRefresh} disabled={state === "loading"}>Aggiorna ZDT</button>
      </div>
      {state === "loading" ? <span className="ui-muted">Caricamento ZDT…</span> : state === "error" ?
        <span className="ui-alert error">ZDT non disponibile. L’occupazione mostra solo AppTask. Riprova con Aggiorna ZDT.</span> : <>
        <span className="ui-muted" style={{ fontSize: 13 }}>
          Carico mensile = ore ZDT + proposte AppTask ancora da coprire. Per i collegamenti incerti le ore possono essere conteggiate due volte fino alla verifica.
        </span>
        {result.unresolvedResources > 0 && <span className="ui-muted" style={{ fontSize: 12 }}>
          Alcuni nominativi ZDT non sono associabili univocamente al Team AppTask e non entrano nel carico.
        </span>}
        <details>
          <summary style={{ cursor: "pointer", fontWeight: 600 }}>Proposte AppTask · {proposals.length}</summary>
          <div style={{ display: "grid", gap: 8, marginTop: 10 }}>
            {proposals.map(t => {
              const r = result.tasks.get(t.id);
              if (!r) return null;
              return <div key={t.id} style={{ borderTop: "1px solid var(--line-soft)", paddingTop: 8 }}>
                <button className="ui-btn sm" onClick={() => onSelect(t.id)}>{names.get(t.assigneeId!) || "Risorsa"} · {t.commessa}</button>
                <span style={{ marginLeft: 8, color: reconciliationColors[r.status], fontWeight: 600 }}>{reconciliationLabels[r.status]}</span>
                <div className="ui-muted" style={{ fontSize: 12, marginTop: 4 }}>
                  {t.description} · {fmtNum(t.hours, 2)} h AppTask · {fmtNum(r.matched, 2)} h associate ZDT · {fmtNum(r.confirmed, 2)} h confermate
                </div>
                {r.status === "changed" && <div className="ui-muted" style={{ fontSize: 12 }}>
                  Date ZDT · {[...r.zdtDays].sort(([a], [b]) => a.localeCompare(b)).map(([day, h]) => day + " (" + fmtNum(h, 2) + " h)").join(" · ")}
                </div>}
              </div>;
            })}
            {!proposals.length && <span className="ui-muted">Nessuna proposta nel mese.</span>}
          </div>
        </details>
        <details>
          <summary style={{ cursor: "pointer", fontWeight: 600 }}>Attività ZDT senza collegamento certo · {zdtOnly.length}</summary>
          <div style={{ display: "grid", gap: 8, marginTop: 10 }}>
            {zdtOnly.slice(0, 100).map(e => <div key={[e.member, e.job, e.description, e.day].join("|")} style={{ borderTop: "1px solid var(--line-soft)", paddingTop: 8, fontSize: 13 }}>
              <strong>{names.get(e.member)} · {e.job} · {e.day}</strong>
              <div className="ui-muted">{e.description} · {fmtNum(e.hours, 2)} h ZDT · {fmtNum(e.confirmed, 2)} h confermate</div>
            </div>)}
            {zdtOnly.length > 100 && <span className="ui-muted">Mostrate le prime 100 attività.</span>}
            {!zdtOnly.length && <span className="ui-muted">Nessuna attività senza collegamento.</span>}
          </div>
        </details>
      </>}
    </section>
  );
}
