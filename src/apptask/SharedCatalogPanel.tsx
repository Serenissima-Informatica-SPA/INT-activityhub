import { useMemo, useState } from "react";
import { catalogCode, searchCatalog, type CatalogJob } from "./lib/sharedJobCatalog";

export default function SharedCatalogPanel({ catalog, error, retry, visibleCodes }: {
  catalog: Map<string, CatalogJob> | null; error: boolean; retry: () => void; visibleCodes: string[];
}) {
  const [query, setQuery] = useState("");
  const rows = useMemo(() => {
    if (!catalog) return [];
    if (query.trim().length >= 2) return searchCatalog(catalog, query);
    return [...new Set(visibleCodes.map(catalogCode).filter(Boolean))].sort().map(code =>
      catalog.get(code) ?? { code, customerCode: "", customerName: "", lines: [], conflict: false });
  }, [catalog, query, visibleCodes]);
  return <section className="ui-card ui-card-pad">
    <details>
      <summary style={{ cursor: "pointer", fontWeight: 600 }}>Anagrafica comune clienti e commesse</summary>
      <div style={{ display: "grid", gap: 10, marginTop: 12 }}>
        <span className="ui-muted" style={{ fontSize: 13 }}>Codici e clienti da NAV. Le attività ZDT si collegano tramite il codice commessa.</span>
        <label>Cerca in tutta l’anagrafica
          <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Cliente, codice o attività" />
        </label>
        {error ? <span role="alert">Anagrafica non disponibile. <button onClick={retry}>Riprova</button></span> :
          !catalog ? <span>Caricamento anagrafica…</span> : <>
            <span className="ui-muted">{query.trim().length >= 2 ? "Risultati ricerca" : "Commesse presenti nel mese"} · {rows.length}</span>
            <div style={{ maxHeight: 300, overflow: "auto", display: "grid", gap: 6 }}>
              {rows.slice(0, 100).map(job => <div key={job.code} style={{ borderBottom: "1px solid var(--line-soft)", padding: "5px 0", fontSize: 13 }}>
                <strong>{job.code}</strong> · {job.conflict ? "Cliente non univoco" : job.customerName || "Non presente in NAV"}
                {job.customerCode && <span className="ui-muted"> · {job.customerCode}</span>}
                <span className="ui-muted"> · {job.lines.length} righe NAV</span>
              </div>)}
              {!rows.length && <span className="ui-muted">Nessun risultato.</span>}
              {rows.length > 100 && <span className="ui-muted">Mostrati i primi 100 risultati.</span>}
            </div>
          </>}
      </div>
    </details>
  </section>;
}
