import { useMemo, useState } from "react";
import { catalogCode, loadSharedJobCatalog, searchCatalog, useSharedJobCatalog, type CatalogJob, type CatalogLine } from "./lib/sharedJobCatalog";
import type { Task } from "./types";

export async function resolveCatalogTask<T extends Pick<Task, "commessa" | "client">>(task: T, previousCode?: string): Promise<T> {
  const catalog = await loadSharedJobCatalog();
  const code = catalogCode(task.commessa);
  const job = catalog.get(code);
  if (!job || job.conflict || !job.customerName) {
    if (!job && previousCode && code === catalogCode(previousCode)) return task;
    throw new Error("Seleziona una commessa con cliente univoco dall’anagrafica NAV.");
  }
  return { ...task, commessa: job.code, client: job.customerName };
}

export default function SharedJobPicker({ value, onSelect }: {
  value: string; onSelect: (job: CatalogJob, line?: CatalogLine) => void;
}) {
  const { catalog, error, retry } = useSharedJobCatalog();
  const [query, setQuery] = useState("");
  const matches = useMemo(() => catalog && query.trim().length >= 2 ? searchCatalog(catalog, query) : [], [catalog, query]);
  const selected = catalog?.get(catalogCode(value));
  return <div style={{ display: "grid", gap: 7 }}>
    <label>
      Anagrafica comune · cerca cliente o commessa
      <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Codice, cliente o attività" />
    </label>
    {error && <span role="alert">Anagrafica non disponibile. <button type="button" onClick={retry}>Riprova</button></span>}
    {!catalog && !error && <small>Caricamento anagrafica…</small>}
    {query.trim().length >= 2 && catalog && <label>
      Risultati
      <select value="" onChange={e => {
        const job = catalog.get(e.target.value);
        if (job && !job.conflict) { onSelect(job, job.lines.length === 1 ? job.lines[0] : undefined); setQuery(""); }
      }}>
        <option value="">{matches.length ? "Seleziona commessa" : "Nessuna corrispondenza"}</option>
        {matches.map(job => <option key={job.code} value={job.code} disabled={job.conflict}>
          {job.code} · {job.customerName || "Cliente assente"}{job.conflict ? " · cliente da verificare" : ""}
        </option>)}
      </select>
    </label>}
    {selected && !selected.conflict && <>
      <small>NAV · {selected.code} · {selected.customerName} {selected.customerCode ? "(" + selected.customerCode + ")" : ""}</small>
      {selected.lines.length > 0 && <label>
        Attività / riga NAV
        <select value="" onChange={e => {
          const line = selected.lines[Number(e.target.value)];
          if (e.target.value !== "" && line) onSelect(selected, line);
        }}>
          <option value="">Scegli una descrizione</option>
          {selected.lines.map((line, i) => <option key={i} value={i}>
            {line.task} / {line.row} · {line.description}
          </option>)}
        </select>
      </label>}
    </>}
    {selected?.conflict && <small role="alert">Cliente NAV non univoco per questa commessa.</small>}
    {catalog && value && !selected && <small role="status">Commessa non trovata nell’anagrafica NAV.</small>}
  </div>;
}
