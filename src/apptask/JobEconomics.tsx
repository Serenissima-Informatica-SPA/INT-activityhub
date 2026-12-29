import { useEffect, useMemo, useState } from "react";
import { getActivityRevenue, getJobs } from "../api";
import { buildJobEconomics, jobEconomicsKey, sumJobEconomics, type JobEconomics } from "./lib/jobEconomics";

type EconomicsState = {
  status: "loading" | "ready" | "error";
  values: Map<string, JobEconomics>;
};
const euro = (value: number | null | undefined) => value == null
  ? "—"
  : value.toLocaleString("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 2 });
const todayInRome = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Rome" }).format(new Date());

export function useJobEconomics(version: number): EconomicsState {
  const [state, setState] = useState<EconomicsState>({ status: "loading", values: new Map() });
  useEffect(() => {
    let active = true;
    setState({ status: "loading", values: new Map() });
    Promise.all([
      getJobs({ excludeTrasferta: false, excludeMatching: false }),
      getActivityRevenue()
    ]).then(([jobs, revenue]) => {
      if (active) setState({ status: "ready", values: buildJobEconomics(jobs, revenue, todayInRome()) });
    }).catch(() => {
      if (active) setState({ status: "error", values: new Map() });
    });
    return () => { active = false; };
  }, [version]);
  return state;
}

const fields = [
  ["sold", "Venduto NAV ToBill"],
  ["confirmed", "Confermato stimato"],
  ["unconfirmed", "Da confermare"],
  ["planned", "Pianificato"]
] as const;

export function EconomicsSummary({ state, jobNumbers }: { state: EconomicsState; jobNumbers: string[] }) {
  const total = useMemo(() => sumJobEconomics(jobNumbers.map((job) => state.values.get(jobEconomicsKey(job)))), [state, jobNumbers]);
  return (
    <section className="job-economics-summary" aria-label="Riepilogo economico commesse">
      <style>{`
        .job-economics-summary { border: 1px solid var(--line); border-radius: 12px; background: var(--surface); padding: 16px; }
        .job-economics-summary h2 { margin: 0 0 4px; font-size: 17px; }
        .job-economics-summary p { margin: 0 0 12px; color: var(--muted); font-size: 12px; }
        .job-economics-cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(150px, 100%), 1fr)); gap: 10px; }
        .job-economics-card { display: flex; flex-direction: column; gap: 4px; padding: 12px; border: 1px solid var(--line); border-radius: 9px; background: #f8fafc; }
        .job-economics-card span, .job-economics-strip span { color: var(--muted); font-size: 12px; }
        .job-economics-card strong { font-size: 20px; font-variant-numeric: tabular-nums; color: var(--ink); }
        .job-economics-strip { display: flex; flex-wrap: wrap; gap: 8px 24px; padding: 8px 16px 10px 48px; background: #f3f7fc; border-bottom: 1px solid var(--line-soft); }
        .job-economics-strip > div { display: flex; align-items: baseline; gap: 6px; }
        .job-economics-strip strong { color: var(--ink); font-size: 13px; font-variant-numeric: tabular-nums; }
        .job-economics-warning { color: #a85a00 !important; }
      `}</style>
      <h2>Riepilogo economico</h2>
      <p>Commesse filtrate · righe NAV associate a ZDT con ToBill attivo · tutte le risorse e il periodo disponibili nel feed.</p>
      {state.status === "loading" ? <p>Caricamento dati economici…</p> :
        state.status === "error" ? <p className="job-economics-warning" role="status">Dati economici non disponibili. Riprova con Aggiorna dati.</p> :
        <>
          <div className="job-economics-cards">
            {fields.map(([key, label]) => <div className="job-economics-card" key={key}><span>{label}</span><strong>{euro(total[key])}</strong></div>)}
          </div>
          {total.incomplete && <p className="job-economics-warning" style={{ margin: "10px 0 0" }}>Totali parziali · alcune righe hanno dati o tariffe da verificare.</p>}
        </>}
    </section>
  );
}

export function EconomicsStrip({ value }: { value?: JobEconomics }) {
  return (
    <div className="job-economics-strip" aria-label="Valori economici della commessa">
      {fields.map(([key, label]) => <div key={key}><span>{label}</span><strong>{euro(value?.[key])}</strong></div>)}
      {(!value || value.incomplete) && <span className="job-economics-warning">Dati da verificare</span>}
    </div>
  );
}
