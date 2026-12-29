import { useEffect, useMemo, useState } from "react";
import { getActivityLogs } from "../../api";
import type { Member, Task } from "../types";
import type { CatalogJob } from "./sharedJobCatalog";
import { reconcileZdt } from "./zdtReconciliation";

/** Stessa sorgente e stessa riconciliazione per calendario e budget nelle statistiche. */
export function useZdtReconciliation(tasks: Task[], members: Member[], catalog: Map<string, CatalogJob> | null, version = 0) {
  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");

  useEffect(() => {
    let active = true;
    setState("loading");
    getActivityLogs().then(data => {
      if (active) { setRows(data); setState("ready"); }
    }).catch(() => { if (active) setState("error"); });
    return () => { active = false; };
  }, [version]);

  const reconciliation = useMemo(() => reconcileZdt(tasks, members, rows, catalog), [tasks, members, rows, catalog]);
  return { reconciliation, state };
}
