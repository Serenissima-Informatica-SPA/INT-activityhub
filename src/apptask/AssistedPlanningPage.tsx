import { useEffect, useMemo, useState } from "react";
import { getActivityLogs } from "../api";
import { createTask } from "./api";
import type { Member, Task } from "./types";
import { useJobBudgets } from "./lib/jobBudgets";
import { useSharedJobCatalog } from "./lib/sharedJobCatalog";
import { reconcileZdt } from "./lib/zdtReconciliation";
import { capacitySummary, earliestStart, planningHorizon, planningRecords, planningToday, resourceLoad, simulatePlan,
  type PlanningSettings, type Simulation } from "./lib/assistedPlanning";
import { addDays, parseDate, formatDate } from "./lib/planning";
import { loadPlanningSettings, savePlanningSettings } from "./lib/assistedPlanningStore";
import "./AssistedPlanningPage.css";

type Props = { tasks: Task[]; members: Member[]; onTasksUpdate: (tasks: Task[]) => void; onCalendar: () => void };
const fmt = (n: number) => n.toLocaleString("it-IT", { maximumFractionDigits: 2 });
const displayDay = (s?: string) => s ? s.split("-").reverse().join("/") : "—";
const message = (e: unknown) => e instanceof Error ? e.message : "Operazione non riuscita.";

export default function AssistedPlanningPage({ tasks, members, onTasksUpdate, onCalendar }: Props) {
  const { budgets, error: budgetError } = useJobBudgets();
  const { catalog, error: catalogError } = useSharedJobCatalog();
  const [rows, setRows] = useState<Record<string, unknown>[] | null>(null);
  const [settings, setSettings] = useState<Record<string, PlanningSettings> | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(60);
  const [selected, setSelected] = useState("");
  const [draft, setDraft] = useState<PlanningSettings>({});
  const [simulation, setSimulation] = useState<Simulation | null>(null);
  const [busy, setBusy] = useState(false);
  const [partialHours, setPartialHours] = useState("");
  const [windowOffset, setWindowOffset] = useState(0);
  const today = planningToday();

  useEffect(() => {
    let active = true;
    setError(""); setRows(null); setSettings(null);
    Promise.all([getActivityLogs(), loadPlanningSettings()]).then(([r, s]) => {
      if (active) { setRows(r); setSettings(s); }
    }).catch(e => { if (active) setError(message(e)); });
    return () => { active = false; };
  }, [attempt]);
  const reconciliation = useMemo(() => reconcileZdt(tasks, members, rows ?? [], catalog), [tasks, members, rows, catalog]);
  const records = useMemo(() => budgets && rows && settings
    ? planningRecords(budgets, rows, tasks, reconciliation, today, settings) : [],
  [budgets, rows, tasks, reconciliation, today, settings]);
  const selectedRecord = records.find(r => r.job.jobNo.toUpperCase() === selected);
  const matching = useMemo(() => {
    const q = search.trim().toLowerCase();
    return records.filter(r => (r.toPlan > 0.00001 || !!settings?.[r.job.jobNo.toUpperCase()] || r.job.jobNo.toUpperCase() === selected)
      && (!q || [r.job.jobNo, r.job.customer, r.job.description].join(" ").toLowerCase().includes(q)))
      .sort((a, b) => {
        const ad = settings?.[a.job.jobNo.toUpperCase()]?.dueDate || "9999";
        const bd = settings?.[b.job.jobNo.toUpperCase()]?.dueDate || "9999";
        return ad.localeCompare(bd) || b.toPlan - a.toPlan || a.job.jobNo.localeCompare(b.job.jobNo);
      });
  }, [records, search, settings, selected]);
  const lines = useMemo(() => {
    const descriptions = catalog?.get(selected)?.lines.map(l => l.description).filter(Boolean) ?? [];
    return [...new Set(descriptions)].sort();
  }, [catalog, selected]);
  const load = useMemo(() => draft.memberId
    ? resourceLoad(draft.memberId, tasks, reconciliation, today, addDays(today, 729)) : new Map<string, number>(),
  [draft.memberId, tasks, reconciliation, today]);
  const windowStart = (() => {
    const d = parseDate(today);
    return windowOffset === 0 ? today : formatDate(new Date(d.getFullYear(), d.getMonth() + windowOffset, 1));
  })();
  const windowEnd = (() => {
    const d = parseDate(today);
    const end = formatDate(new Date(d.getFullYear(), d.getMonth() + windowOffset + 3, 0));
    return end < addDays(today, 729) ? end : addDays(today, 729);
  })();
  const capacity = useMemo(() => capacitySummary(windowStart, windowEnd, load), [windowStart, windowEnd, load]);
  const selectJob = (job: string) => {
    const stored = settings?.[job] ?? {};
    const logged = records.find(r => r.job.jobNo.toUpperCase() === job)?.logged ?? 0;
    const adjusted = stored.remainingHours === undefined ? undefined
      : Math.max(0, stored.remainingHours - Math.max(0, logged - (stored.estimatedAtLogged ?? logged)));
    setSelected(job); setDraft({ ...stored, remainingHours: adjusted, estimatedAtLogged: logged });
    setSimulation(null); setPartialHours(""); setNotice(""); setError("");
  };
  const change = (patch: Partial<PlanningSettings>) => {
    setDraft(prev => ({ ...prev, ...patch })); setSimulation(null); setNotice("");
  };
  const valid = () => {
    if (draft.remainingHours !== undefined && (!Number.isFinite(draft.remainingHours) || draft.remainingHours < 0)) return "La stima residua deve essere positiva o zero.";
    if (draft.lagDays !== undefined && (!Number.isInteger(draft.lagDays) || draft.lagDays < 0 || draft.lagDays > 365)) return "L’attesa deve essere tra 0 e 365 giorni lavorativi.";
    if (partialHours && (!Number.isFinite(Number(partialHours)) || Number(partialHours) <= 0)) return "Le ore da simulare devono essere maggiori di zero.";
    return "";
  };
  const save = async () => {
    const problem = valid(); if (problem) { setError(problem); return false; }
    try {
      const saved = { ...draft, estimatedAtLogged: selectedRecord?.logged ?? 0 };
      await savePlanningSettings(selected, saved);
      setSettings(prev => ({ ...prev, [selected]: saved }));
      setDraft(saved);
      setError(""); setNotice("Vincoli e stima salvati.");
      return true;
    } catch (e) { setError(message(e)); return false; }
  };
  const simulate = () => {
    setError(""); setNotice(""); setSimulation(null);
    const problem = valid(); if (problem) { setError(problem); return; }
    if (!selectedRecord || !draft.memberId || !members.some(m => m.id === draft.memberId)) { setError("Scegli una risorsa."); return; }
    if (catalogError || !catalog) { setError("Il catalogo NAV deve essere disponibile per simulare."); return; }
    const remaining = draft.remainingHours ?? Math.max(0, selectedRecord.job.sold - selectedRecord.logged);
    const toPlan = Math.max(0, remaining - selectedRecord.reserved);
    const amount = partialHours ? Number(partialHours) : toPlan;
    if (amount > toPlan + 0.00001) { setError("Le ore richieste superano il residuo ancora da pianificare. Aggiorna la stima residua se necessario."); return; }
    if (amount <= 0) { setError("Non ci sono ore residue da pianificare."); return; }
    const start = earliestStart(today, draft);
    if (!start) { setError("Inserisci la data di go-live per la dipendenza indicata."); return; }
    setSimulation(simulatePlan(amount, start, draft.dueDate, load, planningHorizon(today, start)));
  };
  const confirm = async () => {
    if (!simulation || simulation.blocked || !simulation.allocations.length || !selectedRecord || !draft.memberId) return;
    setBusy(true); setError(""); setNotice("");
    const created: Task[] = [];
    try {
      if (!(await save())) return;
      const description = draft.description || selectedRecord.job.description || selected;
      for (const a of simulation.allocations) {
        const task = await createTask({ id: crypto.randomUUID(), commessa: selected, description,
          client: selectedRecord.job.customer, hours: a.hours, assigneeId: draft.memberId,
          startDate: a.day, endDate: a.day, status: "todo" });
        created.push(task);
      }
      setNotice(`Piano confermato: ${created.length} giornate inserite in AppTask.`);
    } catch (e) {
      setError(`${message(e)} ${created.length ? `Salvate ${created.length} giornate. Ripeti la simulazione per il residuo.` : "Nessuna giornata salvata."}`);
    } finally {
      if (created.length) onTasksUpdate([...created, ...tasks]);
      setSimulation(null); setBusy(false);
    }
  };
  const ready = !!budgets && !!rows?.length && settings !== null && !!catalog;
  return <section className="assist-plan">
    <header className="assist-head">
      <div><small>APPTask · Pianificazione</small><h1>Pianificazione assistita</h1>
      <p>Assegna una risorsa, imposta i vincoli e verifica la distribuzione prima di confermare.</p></div>
      <button onClick={onCalendar}>Apri calendario</button>
    </header>
    {(error || budgetError || catalogError) && <div className="assist-error" role="alert">
      {error || budgetError || "Catalogo NAV non disponibile."} <button onClick={() => setAttempt(n => n + 1)}>Ricarica dati</button>
    </div>}
    {notice && <div className="assist-notice" role="status">{notice}</div>}
    {rows?.length === 0 && <p className="assist-error">Il feed ZDT è vuoto. La simulazione è sospesa fino al ripristino dei dati.</p>}
    {!ready && rows === null && !error && !budgetError && !catalogError && <p>Caricamento di commesse, calendario e vincoli…</p>}
    {ready && <div className="assist-grid">
      <aside className="assist-card">
        <h2>Da pianificare</h2>
        <input aria-label="Cerca commessa" placeholder="Commessa o cliente" value={search}
          onChange={e => { setSearch(e.target.value); setLimit(60); }} />
        <p className="assist-muted">{matching.length} commesse · ordinate per consegna</p>
        <div className="assist-list">{matching.slice(0, limit).map(r => {
          const code = r.job.jobNo.toUpperCase(), due = settings?.[code]?.dueDate;
          return <button key={code} className={selected === code ? "chosen" : ""} onClick={() => selectJob(code)}>
            <strong>{code} · {r.job.customer}</strong><span>{fmt(r.toPlan)} h da pianificare{due ? ` · entro ${displayDay(due)}` : ""}</span>
          </button>;
        })}</div>
        {matching.length > limit && <button onClick={() => setLimit(n => n + 60)}>Mostra altre</button>}
        {!matching.length && <p>Nessuna commessa trovata.</p>}
      </aside>
      <main className="assist-card">
        {!selectedRecord ? <p>Seleziona una commessa per prepararne il piano.</p> : <>
          <h2>{selected} · {selectedRecord.job.customer}</h2>
          <div className="assist-metrics">
            {[["Vendute", selectedRecord.job.sold], ["Loggate ZDT", selectedRecord.logged],
              ["Già pianificate", selectedRecord.reserved],
              ["Da pianificare", Math.max(0, (draft.remainingHours ?? Math.max(0, selectedRecord.job.sold - selectedRecord.logged)) - selectedRecord.reserved)]]
              .map(([label, value]) => <div key={label}><small>{label}</small><strong>{fmt(Number(value))} h</strong></div>)}
          </div>
          <div className="assist-fields">
            <label>Risorsa<select value={draft.memberId || ""} onChange={e => change({ memberId: e.target.value })}>
              <option value="">Seleziona risorsa</option>{members.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select></label>
            <label>Attività NAV<select value={draft.description || ""} onChange={e => change({ description: e.target.value })}>
              <option value="">Descrizione commessa</option>{lines.map(l => <option key={l} value={l}>{l}</option>)}
            </select></label>
            <label>Stima residua totale (h)<input type="number" min="0" step="0.25" placeholder="Automatica"
              value={draft.remainingHours ?? ""} onChange={e => change({ remainingHours: e.target.value === "" ? undefined : Number(e.target.value) })} /></label>
            <label>Consegna richiesta<input type="date" value={draft.dueDate || ""} onChange={e => change({ dueDate: e.target.value })} /></label>
            <label>Progetto o sistema dipendente da<input placeholder="Es. go-live Business Central" value={draft.dependency || ""}
              onChange={e => change({ dependency: e.target.value })} /></label>
            <label>Data go-live<input type="date" value={draft.goLive || ""} onChange={e => change({ goLive: e.target.value })} /></label>
            <label>Attesa dopo il go-live (giorni lavorativi)<input type="number" min="0" max="365" value={draft.lagDays ?? 0}
              onChange={e => change({ lagDays: Number(e.target.value) })} /></label>
            <label>Ore per questa proposta (facoltative)<input type="number" min="0" step="0.25" placeholder="Tutto il residuo"
              value={partialHours} onChange={e => { setPartialHours(e.target.value); setSimulation(null); }} /></label>
            <label className="assist-wide">Note<input value={draft.notes || ""} onChange={e => change({ notes: e.target.value })} /></label>
          </div>
          <p className="assist-muted">La stima residua è il lavoro ancora da svolgere, comprese le ore già pianificate. Senza modifica viene calcolata dal venduto meno le ore loggate.</p>
          {reconciliation.unresolvedResources > 0 && <p className="assist-error">Alcune risorse ZDT non sono riconosciute in AppTask. Verifica le associazioni prima di confermare il carico.</p>}
          <div className="assist-actions">
            <button disabled={busy} onClick={() => { setError(""); void save(); }}>Salva vincoli</button>
            <button disabled={busy} className="assist-primary" onClick={simulate}>Simula distribuzione</button>
          </div>
          {draft.memberId && <div className="assist-result">
            <h2>Carico della risorsa</h2>
            <div className="assist-actions">
              <button disabled={windowOffset === 0} onClick={() => setWindowOffset(n => Math.max(0, n - 3))}>‹ Periodo precedente</button>
              <button disabled={addDays(windowEnd, 1) >= addDays(today, 729)}
                onClick={() => setWindowOffset(n => n + 3)}>Periodo successivo ›</button>
            </div>
            <div className="assist-capacity">
              {[...capacity.months].map(([month, v]) => <div key={month}>
                <strong>{parseDate(month + "-01").toLocaleDateString("it-IT", { month: "long", year: "numeric" })}</strong>
                <span>{fmt(v.occupied)} / {fmt(v.capacity)} h occupate</span>
                <span>{fmt(v.free)} h libere{v.over > 0 ? ` · ${fmt(v.over)} h oltre capacità` : ""}</span>
              </div>)}
            </div>
            <details><summary>Dettaglio settimanale</summary>
              <div className="assist-days">{[...capacity.weeks].map(([day, v]) => <div key={day}>
                <span>Dal {displayDay(day)}</span><strong>{fmt(v.free)} h libere</strong>
              </div>)}</div>
            </details>
          </div>}
          {simulation && <div className="assist-result">
            <h2>Proposta di pianificazione</h2>
            <p>{displayDay(simulation.start)} – {displayDay(simulation.finish)} · {fmt(simulation.allocations.reduce((n, a) => n + a.hours, 0))} h</p>
            {simulation.late && <p className="assist-error">La consegna richiesta è a rischio. Puoi cambiare risorsa, vincoli o stima.</p>}
            {simulation.blocked && <p className="assist-error">Restano {fmt(simulation.unallocated)} h fuori dall’orizzonte di due anni.</p>}
            <div className="assist-days">{simulation.allocations.map(a => <div key={a.day}><span>{displayDay(a.day)}</span><strong>{fmt(a.hours)} h</strong></div>)}</div>
            <button className="assist-primary" disabled={busy || simulation.blocked} onClick={() => void confirm()}>
              {busy ? "Salvataggio…" : "Conferma in AppTask"}
            </button>
          </div>}
        </>}
      </main>
    </div>}
  </section>;
}
