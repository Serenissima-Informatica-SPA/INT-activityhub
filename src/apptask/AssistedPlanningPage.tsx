import { useEffect, useMemo, useState } from "react";
import { getActivityLogs, getNavJobs } from "../api";
import { createTask } from "./api";
import type { Member, Task } from "./types";
import { useSharedJobCatalog } from "./lib/sharedJobCatalog";
import { reconcileZdt } from "./lib/zdtReconciliation";
import { capacitySummary, earliestStart, planningHorizon, planningToday, resourceLoad, simulatePlan,
  type PlanningSettings, type Simulation } from "./lib/assistedPlanning";
import { loadPlanningSettings, savePlanningSettings } from "./lib/assistedPlanningStore";
import { buildRowBudgets, eligibleJob, existingPlanningJobs, memberInPlanningGroup, rowPlanningRecords, type JobDiagnostic, type PlanningGroup, type RowBudget } from "./lib/rowPlanning";
import { addDays, parseDate, formatDate } from "./lib/planning";

type Props = { tasks: Task[]; members: Member[]; onTasksUpdate: (tasks: Task[]) => void; onCalendar: () => void };
const fmt = (n: number) => n.toLocaleString("it-IT", { maximumFractionDigits: 2 });
const displayDay = (s?: string) => s ? s.split("-").reverse().join("/") : "—";
const message = (e: unknown) => e instanceof Error ? e.message : "Operazione non riuscita.";

export default function AssistedPlanningPage({ tasks, members, onTasksUpdate, onCalendar }: Props) {
  const { catalog, error: catalogError } = useSharedJobCatalog();
  const [budgets, setBudgets] = useState<Map<string, RowBudget> | null>(null);
  const [conflicts, setConflicts] = useState(0);
  const [other, setOther] = useState(0);
  const [otherKeys, setOtherKeys] = useState<Set<string>>(new Set());
  const [diagnostics, setDiagnostics] = useState<Map<string, JobDiagnostic>>(new Map());
  const [showCovered, setShowCovered] = useState(false);
  const [rows, setRows] = useState<Record<string, unknown>[] | null>(null);
  const [settings, setSettings] = useState<Record<string, PlanningSettings> | null>(null);
  const [group, setGroup] = useState<PlanningGroup>("BI");
  const [selected, setSelected] = useState("");
  const [draft, setDraft] = useState<PlanningSettings>({});
  const [simulation, setSimulation] = useState<Simulation | null>(null);
  const [partial, setPartial] = useState("");
  const [search, setSearch] = useState("");
  const [presence, setPresence] = useState<"all" | "new" | "existing">("all");
  const [limit, setLimit] = useState(60);
  const [offset, setOffset] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const today = planningToday();

  useEffect(() => {
    let active = true;
    setError(""); setRows(null); setSettings(null); setBudgets(null);
    Promise.all([getNavJobs().then(buildRowBudgets), getActivityLogs(), loadPlanningSettings()]).then(([b, r, s]) => {
      if (active) { setBudgets(b.budgets); setConflicts(b.conflicts); setOther(b.other); setOtherKeys(b.otherKeys); setDiagnostics(b.diagnostics); setRows(r); setSettings(s); }
    }).catch(e => { if (active) setError(message(e)); });
    return () => { active = false; };
  }, [attempt]);
  const reconciliation = useMemo(() => reconcileZdt(tasks, members, rows ?? [], catalog), [tasks, members, rows, catalog]);
  const result = useMemo(() => budgets && rows && settings
    ? rowPlanningRecords(budgets, rows, tasks, reconciliation, today, settings, otherKeys) : { records: [], unmatched: 0, uncertainJobs: new Set<string>() },
  [budgets, rows, tasks, reconciliation, today, settings, otherKeys]);
  const record = result.records.find(r => r.job.key === selected);
  const existing = useMemo(() => existingPlanningJobs(rows ?? [], tasks), [rows, tasks]);
  const groupCounts = useMemo(() => {
    const jobs = new Set(result.records.filter(r => r.job.group === group && !r.fullyConfirmed && r.job.sold > 0).map(r => r.job.jobNo));
    const old = [...jobs].filter(j => existing.has(j)).length;
    return { all: jobs.size, new: jobs.size - old, existing: old };
  }, [result, group, settings, existing]);
  const groupMembers = useMemo(() => members.filter(m => memberInPlanningGroup(m, group)), [members, group]);
  const matching = useMemo(() => {
    const q = search.trim().toLowerCase();
    return result.records.filter(r => r.job.group === group &&
      (presence === "all" || (presence === "existing") === existing.has(r.job.jobNo)) &&
      (showCovered || !!q || (!r.fullyConfirmed && r.job.sold > 0) || r.job.key === selected) &&
      (!q || [r.job.jobNo, r.job.task, r.job.row, r.job.customer, r.job.description].join(" ").toLowerCase().includes(q)))
      .sort((a, b) => (settings?.[a.job.key]?.dueDate || "9999").localeCompare(settings?.[b.job.key]?.dueDate || "9999")
        || a.job.jobNo.localeCompare(b.job.jobNo) || a.job.task.localeCompare(b.job.task) || a.job.row.localeCompare(b.job.row));
  }, [result, group, settings, selected, search, presence, existing, showCovered]);
  const searchedCode = search.trim().toUpperCase();
  const codeSearch = /^CO[A-Z0-9]+$/.test(searchedCode);
  const searchDiagnostic = codeSearch ? diagnostics.get(searchedCode) : undefined;
  const load = useMemo(() => draft.memberId ? resourceLoad(draft.memberId, tasks, reconciliation, today, addDays(today, 729))
    : new Map<string, number>(), [draft.memberId, tasks, reconciliation, today]);
  const now = parseDate(today);
  const windowStart = offset === 0 ? today : formatDate(new Date(now.getFullYear(), now.getMonth() + offset, 1));
  const end = formatDate(new Date(now.getFullYear(), now.getMonth() + offset + 3, 0));
  const windowEnd = end < addDays(today, 729) ? end : addDays(today, 729);
  const capacity = useMemo(() => capacitySummary(windowStart, windowEnd, load), [windowStart, windowEnd, load]);
  const selectRow = (key: string) => {
    const stored = settings?.[key] ?? {}, logged = result.records.find(r => r.job.key === key)?.logged ?? 0;
    const adjusted = stored.remainingHours === undefined ? undefined
      : Math.max(0, stored.remainingHours - Math.max(0, logged - (stored.estimatedAtLogged ?? logged)));
    setSelected(key); setDraft({ ...stored, remainingHours: adjusted, estimatedAtLogged: logged });
    setSimulation(null); setPartial(""); setError(""); setNotice(""); setOffset(0);
  };
  const changeGroup = (g: PlanningGroup) => {
    setGroup(g); setSelected(""); setDraft({}); setSimulation(null); setSearch(""); setLimit(60); setError(""); setNotice("");
  };
  const change = (patch: Partial<PlanningSettings>) => {
    setDraft(p => ({ ...p, ...patch })); setSimulation(null); setNotice("");
  };
  const valid = () => {
    if (!record || record.job.group !== group) return "Seleziona una riga del gruppo.";
    if (result.uncertainJobs.has(record.job.jobNo)) return "Questa commessa contiene ore senza una riga NAV riconosciuta. Verifica gli abbinamenti prima di pianificare.";
    if (draft.remainingHours !== undefined && (!Number.isFinite(draft.remainingHours) || draft.remainingHours < 0)) return "La stima residua deve essere positiva o zero.";
    if (draft.lagDays !== undefined && (!Number.isInteger(draft.lagDays) || draft.lagDays < 0 || draft.lagDays > 365)) return "L’attesa deve essere tra 0 e 365 giorni lavorativi.";
    if (partial && (!Number.isFinite(Number(partial)) || Number(partial) <= 0)) return "Le ore da simulare devono essere maggiori di zero.";
    return "";
  };
  const save = async () => {
    const problem = valid(); if (problem) { setError(problem); return false; }
    try {
      const saved = { ...draft, estimatedAtLogged: record!.logged };
      await savePlanningSettings(selected, saved);
      setSettings(p => ({ ...p, [selected]: saved })); setDraft(saved);
      setError(""); setNotice("Vincoli della riga salvati."); return true;
    } catch (e) { setError(message(e)); return false; }
  };
  const simulate = () => {
    setError(""); setNotice(""); setSimulation(null);
    const problem = valid(); if (problem) { setError(problem); return; }
    if (!draft.memberId || !groupMembers.some(m => m.id === draft.memberId)) { setError("Scegli una risorsa del gruppo."); return; }
    const remaining = draft.remainingHours ?? Math.max(0, record!.job.sold - record!.logged);
    const toPlan = Math.max(0, remaining - record!.reserved);
    const amount = partial ? Number(partial) : toPlan;
    if (amount > toPlan + 0.00001) { setError("Le ore superano il residuo della riga."); return; }
    if (amount <= 0) { setError("Non ci sono ore residue da pianificare."); return; }
    const start = earliestStart(today, draft);
    if (!start) { setError("Inserisci la data di go-live per la dipendenza indicata."); return; }
    setSimulation(simulatePlan(amount, start, draft.dueDate, load, planningHorizon(today, start)));
  };
  const confirm = async () => {
    if (!simulation || simulation.blocked || !simulation.allocations.length || !record || !draft.memberId) return;
    if (valid() || !groupMembers.some(m => m.id === draft.memberId)) return;
    setBusy(true); setError(""); setNotice("");
    const created: Task[] = [];
    try {
      if (!(await save())) return;
      for (const a of simulation.allocations) {
        created.push(await createTask({ id: crypto.randomUUID(), commessa: record.job.jobNo,
          description: record.job.description || record.job.jobNo, client: record.job.customer,
          navTask: record.job.task, navRow: record.job.row, hours: a.hours, assigneeId: draft.memberId,
          startDate: a.day, endDate: a.day, status: "todo" }));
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
      <div><span className="assist-kicker">APPTask / Pianificazione</span><h1>Pianificazione assistita</h1>
        <p>Organizza le attività per gruppo, verifica la capacità e conferma il piano.</p></div>
      <button className="assist-secondary" onClick={onCalendar}>Apri calendario ↗</button>
    </header>
    <div className="assist-toolbar">
      <div><span className="assist-label">Gruppo risorse</span><div className="assist-segment">{(["BI", "CRM"] as const).map(g =>
        <button key={g} aria-pressed={group === g} disabled={busy} onClick={() => changeGroup(g)}>{g}</button>)}</div></div>
      <div><span className="assist-label">Stato commessa</span><div className="assist-segment">
        {([["all", "Tutte"], ["new", "Nuove"], ["existing", "Già presenti"]] as const).map(([v, label]) =>
          <button key={v} aria-pressed={presence === v} disabled={busy} onClick={() => {
            setPresence(v); setSelected(""); setDraft({}); setSimulation(null); setLimit(60);
          }}>{label} <span>{groupCounts[v]}</span></button>)}</div></div>
      <p className="assist-explain">Nuova significa senza attività in ZDT o AppTask. Già presente indica una commessa con almeno un’attività in uno dei due sistemi.</p>
    </div>
    {(error || catalogError) && <div className="assist-error" role="alert">{error || "Catalogo NAV non disponibile."}
      <button onClick={() => setAttempt(n => n + 1)}>Ricarica dati</button></div>}
    {notice && <div className="assist-notice" role="status">{notice}</div>}
    {rows?.length === 0 && <p className="assist-error">Feed ZDT vuoto. Simulazione sospesa.</p>}
    {!ready && rows === null && !error && !catalogError && <p>Caricamento delle righe NAV e ZDT…</p>}
    {ready && <>
      {(conflicts > 0 || result.unmatched > 0 || other > 0) && <details className="assist-diagnostics">
        <summary>Controlli sui dati NAV e ZDT</summary>
        <p>{conflicts} righe NAV in conflitto · {result.unmatched} registrazioni ZDT senza riga riconosciuta · {other} righe fuori dai gruppi BI e CRM.</p>
      </details>}
      <div className="assist-grid">
        <aside className="assist-card assist-sidebar"><div className="assist-card-heading"><div><span className="assist-kicker">Elenco · {group}</span>
          <h2>Righe da pianificare</h2></div><span className="assist-count">{matching.length}</span></div>
          <input aria-label="Cerca riga" placeholder="Commessa, cliente, attività o riga" value={search}
            onChange={e => { setSearch(e.target.value); setLimit(60); }} />
          <label className="assist-covered"><input type="checkbox" checked={showCovered} onChange={e => setShowCovered(e.target.checked)} />
            Mostra anche righe interamente confermate</label>
          <p className="assist-muted">La ricerca include anche le righe interamente confermate. Le righe solo pianificate restano visibili.</p>
          <div className="assist-list">{matching.slice(0, limit).map(r =>
            <button key={r.job.key} disabled={busy} className={selected === r.job.key ? "chosen" : ""} onClick={() => selectRow(r.job.key)}>
              <span className="assist-list-top"><strong>{r.job.jobNo}</strong>
                <span className={existing.has(r.job.jobNo) ? "assist-badge existing" : "assist-badge new"}>{existing.has(r.job.jobNo) ? "Già presente" : "Nuova"}</span></span>
              <b>{r.job.customer}</b><span>{r.job.description || "Attività senza descrizione"}</span>
              <span className="assist-list-bottom">Task {r.job.task} · Riga {r.job.row}<strong>{fmt(r.toPlan)} h</strong></span>
              {r.fullyConfirmed ? <span className="assist-row-state">Interamente confermata</span>
                : r.toPlan <= 0.00001 && <span className="assist-row-state">Nessuna ulteriore ora da pianificare</span>}
              {(r.logged > 0 || r.reserved > 0) && <span className="assist-row-state">Riga con attività registrate o pianificate</span>}
            </button>)}</div>
          {matching.length > limit && <button onClick={() => setLimit(n => n + 60)}>Mostra altre</button>}
          {!matching.length && <div className="assist-empty-search">
            <strong>Nessuna riga disponibile per il filtro.</strong>
            {codeSearch && (!eligibleJob(searchedCode) ? <p>Il codice non rientra nelle commesse CO25 e successive.</p>
              : !searchDiagnostic ? <p>La commessa non compare nel feed NAV caricato.</p>
              : <><p>{searchDiagnostic.groups.size ? `Gruppi NAV disponibili: ${[...searchDiagnostic.groups].join(", ")}.` : "Nessuna riga NAV assegnata a BI o CRM."}</p>
                {[...searchDiagnostic.reasons].map(reason => <p key={reason}>{reason}</p>)}
                {searchDiagnostic.groups.has(group) && <p>Verifica il filtro Nuove / Già presenti.</p>}</>)}
          </div>}
        </aside>
        <section className="assist-card assist-detail">{!record ? <div className="assist-empty"><span className="assist-kicker">Dettaglio pianificazione</span>
          <h2>Seleziona una riga</h2><p>Apri una riga dall’elenco per assegnare la risorsa e simulare le date.</p></div> : <>
          <div className="assist-detail-head"><div><span className="assist-kicker">Riga NAV · {group}</span>
            <h2>{record.job.jobNo} · {record.job.customer}</h2><p>{record.job.description}</p></div>
            <span className={existing.has(record.job.jobNo) ? "assist-badge existing" : "assist-badge new"}>{existing.has(record.job.jobNo) ? "Già presente" : "Nuova"}</span></div>
          <p className="assist-muted">Task {record.job.task} · Riga {record.job.row} · Risorsa NAV {record.job.resource}</p>
          {result.uncertainJobs.has(record.job.jobNo) && <p className="assist-error">
            Pianificazione sospesa per questa commessa. Alcune ore ZDT o AppTask non hanno una riga NAV riconoscibile.
          </p>}
          {settings?.[record.job.jobNo] && !settings[selected] && <div className="assist-notice">
            Esistono vincoli precedenti a livello commessa. Puoi copiarli su questa riga.
            <button disabled={busy} onClick={() => {
              const old = settings[record.job.jobNo];
              change({ dueDate: old.dueDate, dependency: old.dependency, goLive: old.goLive, lagDays: old.lagDays,
                notes: old.notes, memberId: groupMembers.some(m => m.id === old.memberId) ? old.memberId : undefined });
            }}>Copia vincoli</button>
          </div>}
          <div className="assist-metrics">
            {[["Vendute", record.job.sold], [record.job.navLogged === null ? "Loggate ZDT" : "Loggate NAV", record.job.navLogged ?? record.zdtLogged], ["Confermate ZDT", record.confirmed], ["Già pianificate", record.reserved],
              ["Da pianificare", Math.max(0, (draft.remainingHours ?? Math.max(0, record.job.sold - record.logged)) - record.reserved)]]
              .map(([label, value]) => <div key={label}><small>{label}</small><strong>{fmt(Number(value))} h</strong></div>)}
          </div>
          {record.job.navLogged !== null && Math.abs(record.zdtLogged - record.job.navLogged) > 0.00001 && <p className="assist-notice">
            Il riepilogo ZDT riporta {fmt(record.zdtLogged)} h fino a oggi, NAV {fmt(record.job.navLogged)} h. Il residuo considera le ore confermate entro il loggato NAV. Verifica la differenza prima di confermare il piano.
          </p>}
          <h3 className="assist-section-title">Assegnazione e vincoli</h3>
          <fieldset disabled={busy} className="assist-fields">
            <label>Risorsa {group}<select value={draft.memberId || ""} onChange={e => change({ memberId: e.target.value })}>
              <option value="">Seleziona risorsa</option>{groupMembers.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select></label>
            <label>Stima residua totale (h)<input type="number" min="0" step="0.25" placeholder="Automatica"
              value={draft.remainingHours ?? ""} onChange={e => change({ remainingHours: e.target.value === "" ? undefined : Number(e.target.value) })} /></label>
            <label>Consegna richiesta<input type="date" value={draft.dueDate || ""} onChange={e => change({ dueDate: e.target.value })} /></label>
            <label>Dipendenza<input value={draft.dependency || ""} onChange={e => change({ dependency: e.target.value })} /></label>
            <label>Data go-live<input type="date" value={draft.goLive || ""} onChange={e => change({ goLive: e.target.value })} /></label>
            <label>Attesa lavorativa (giorni)<input type="number" min="0" max="365" value={draft.lagDays ?? 0}
              onChange={e => change({ lagDays: Number(e.target.value) })} /></label>
            <label>Ore per questa proposta<input type="number" min="0" step="0.25" placeholder="Tutto il residuo"
              value={partial} onChange={e => { setPartial(e.target.value); setSimulation(null); }} /></label>
            <label>Note<input value={draft.notes || ""} onChange={e => change({ notes: e.target.value })} /></label>
          </fieldset>
          <p className="assist-muted">Il residuo automatico sottrae dal venduto le ore confermate ZDT entro il loggato NAV. Le ore future già pianificate sono sottratte dalla proposta.</p>
          <div className="assist-actions"><button disabled={busy} onClick={() => void save()}>Salva vincoli</button>
            <button disabled={busy} className="assist-primary" onClick={simulate}>Simula distribuzione</button></div>
          {draft.memberId && <div className="assist-result"><h2>Carico della risorsa</h2>
            <div className="assist-actions"><button disabled={!offset} onClick={() => setOffset(n => Math.max(0, n - 3))}>‹ Prima</button>
              <button disabled={addDays(windowEnd, 1) >= addDays(today, 729)} onClick={() => setOffset(n => n + 3)}>Dopo ›</button></div>
            <div className="assist-capacity">{[...capacity.months].map(([month, v]) => <div key={month}>
              <strong>{parseDate(month + "-01").toLocaleDateString("it-IT", { month: "long", year: "numeric" })}</strong>
              <span>{fmt(v.occupied)} / {fmt(v.capacity)} h occupate</span><span>{fmt(v.free)} h libere</span></div>)}</div>
            <details><summary>Dettaglio settimanale</summary><div className="assist-days">{[...capacity.weeks].map(([day, v]) =>
              <div key={day}><span>{displayDay(day)}</span><strong>{fmt(v.free)} h libere</strong></div>)}</div></details>
          </div>}
          {simulation && <div className="assist-result"><h2>Proposta</h2><p>{displayDay(simulation.start)} – {displayDay(simulation.finish)}</p>
            {simulation.late && <p className="assist-error">Consegna richiesta a rischio.</p>}
            {simulation.blocked && <p className="assist-error">Restano {fmt(simulation.unallocated)} h oltre l’orizzonte di due anni.</p>}
            <div className="assist-days">{simulation.allocations.map(a => <div key={a.day}><span>{displayDay(a.day)}</span><strong>{fmt(a.hours)} h</strong></div>)}</div>
            <button className="assist-primary" disabled={busy || simulation.blocked} onClick={() => void confirm()}>Conferma in AppTask</button>
          </div>}
        </>}</section>
      </div>
    </>}
  </section>;
}
