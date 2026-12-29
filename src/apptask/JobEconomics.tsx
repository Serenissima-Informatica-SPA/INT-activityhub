import { useEffect, useMemo, useState } from "react";
import { getActivityRevenue } from "../api";
import { buildVisibleEconomics, jobEconomicsKey, sumJobEconomics, type JobEconomics, type LineEconomics, type VisiblePlan } from "./lib/jobEconomics";

type EconomicsState = {
  status: "loading" | "ready" | "error";
  values: Map<string, JobEconomics>;
  lines: Map<string, LineEconomics>;
};
const euro = (value: number | null | undefined) => value == null
  ? "—"
  : value.toLocaleString("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 2 });
const hours = (value: number) => value.toLocaleString("it-IT", { maximumFractionDigits: 2 });
const todayInRome = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Rome" }).format(new Date());

export function useJobEconomics(version: number, visible: VisiblePlan[]): EconomicsState {
  const [data, setData] = useState<{ status: EconomicsState["status"]; rows: Record<string, unknown>[] }>({ status: "loading", rows: [] });
  useEffect(() => {
    let active = true;
    setData({ status: "loading", rows: [] });
    getActivityRevenue().then(rows => {
      if (active) setData({ status: "ready", rows });
    }).catch(() => {
      if (active) setData({ status: "error", rows: [] });
    });
    return () => { active = false; };
  }, [version]);
  return useMemo(() => ({
    status: data.status,
    ...buildVisibleEconomics(visible, data.rows, todayInRome())
  }), [data, visible]);
}

const fields = [
  ["sold", "Venduto NAV ToBill"],
  ["confirmed", "Confermato stimato"],
  ["unconfirmed", "Da confermare"],
  ["planned", "Pianificato"]
] as const;

export function EconomicsSummary({ state, jobNumbers }: { state: EconomicsState; jobNumbers: string[] }) {
  const total = useMemo(() => sumJobEconomics(jobNumbers.map(job => state.values.get(jobEconomicsKey(job)))), [state, jobNumbers]);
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
        .job-economics-strip, .job-economics-line { display: flex; flex-wrap: wrap; gap: 8px 24px; padding: 8px 16px 10px 48px; background: #f3f7fc; border-bottom: 1px solid var(--line-soft); }
        .job-economics-strip > div { display: flex; align-items: baseline; gap: 6px; }
        .job-economics-strip strong { color: var(--ink); font-size: 13px; font-variant-numeric: tabular-nums; }
        .job-economics-line { font-size: 12px; color: var(--ink-2); padding-left: 32px; }
        .job-economics-warning { color: #a85a00 !important; }
      `}</style>
      <h2>Riepilogo economico</h2>
      <p>Righe NAV visibili con ToBill attivo · ore ZDT associate per commessa, task e riga.</p>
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

export function EconomicsLine({ value, shared }: { value?: LineEconomics; shared: boolean }) {
  if (shared) return <div className="job-economics-line">Valori economici condivisi con la stessa riga NAV, conteggiati una sola volta.</div>;
  if (!value) return <div className="job-economics-line job-economics-warning">Associazione economica non disponibile.</div>;
  if (value.excluded) return <div className="job-economics-line">Esclusa dalla valorizzazione · ToBill = false.</div>;
  return (
    <div className="job-economics-line">
      {value.soldHours != null && value.soldRate != null &&
        <span>Venduto {hours(value.soldHours)} h × {euro(value.soldRate)}/h = {euro(value.sold)}</span>}
      {value.rates.map(rate => <span key={rate.rate}>
        {euro(rate.rate)}/h · confermate {hours(rate.confirmedHours)} h ({euro(rate.confirmedHours * rate.rate)})
        {" · "}da confermare {hours(rate.unconfirmedHours)} h ({euro(rate.unconfirmedHours * rate.rate)})
        {" · "}pianificate {hours(rate.plannedHours)} h ({euro(rate.plannedHours * rate.rate)})
      </span>)}
      {value.incomplete && <span className="job-economics-warning">Dati o tariffa da verificare.</span>}
    </div>
  );
}
