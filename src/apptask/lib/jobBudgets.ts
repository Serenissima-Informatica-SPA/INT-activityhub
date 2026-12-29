import { useEffect, useState } from "react";
import { getJobs } from "../api";
import { normalizeJobNo, num, type JobBudget } from "./jobPlanning";

export { computeJobPlanning, normalizeJobNo, type JobBudget, type JobPlanning } from "./jobPlanning";

const PAGE = 5000;
let cache: Promise<Map<string, JobBudget>> | null = null;

export function loadJobBudgets(): Promise<Map<string, JobBudget>> {
  if (!cache) {
    cache = (async () => {
      const map = new Map<string, JobBudget>();
      for (let offset = 0; offset < 1_000_000; offset += PAGE) {
        const chunk = await getJobs({ limit: PAGE, offset, excludeTrasferta: true, excludeMatching: false });
        for (const row of chunk) {
          const key = normalizeJobNo(row.JobNo);
          if (!key) continue;
          const b = map.get(key) ?? {
            jobNo: String(row.JobNo || "").trim(),
            customer: String(row["Customer Name"] || ""),
            description: String(row.job_description || "").trim(),
            division: String(row.Division || "").trim(),
            sold: 0,
            logged: 0,
            invoiced: 0
          };
          b.sold += num(row.Quantity);
          b.logged += num(row["Ore Loggate"]);
          b.invoiced += num(row["Ore Vendute Fatturate"]);
          map.set(key, b);
        }
        if (chunk.length < PAGE) break;
      }
      return map;
    })().catch((err) => {
      cache = null;
      throw err;
    });
  }
  return cache;
}

/** Budget delle commesse, caricato una volta sola e condiviso tra le pagine. */
export function useJobBudgets() {
  const [budgets, setBudgets] = useState<Map<string, JobBudget> | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    loadJobBudgets()
      .then((m) => alive && setBudgets(m))
      .catch((e) => alive && setError(e instanceof Error ? e.message : "Dati commesse non disponibili"));
    return () => {
      alive = false;
    };
  }, []);
  return { budgets, error };
}
