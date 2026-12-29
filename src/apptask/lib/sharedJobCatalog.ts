import { useEffect, useState } from "react";
import { getJobs } from "../api";

export type CatalogLine = { task: string; row: string; description: string; resources?: string[] };
export type CatalogJob = {
  code: string; customerCode: string; customerName: string; lines: CatalogLine[]; conflict: boolean;
};
export const catalogCode = (value: unknown) => String(value ?? "").trim().toUpperCase();
const searchKey = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
let cache: Promise<Map<string, CatalogJob>> | null = null;

// NAV supplies the shared job and customer codes. ZDT references the job code.
export function loadSharedJobCatalog(): Promise<Map<string, CatalogJob>> {
  if (!cache) cache = (async () => {
    const jobs = new Map<string, CatalogJob>();
    const lineKeys = new Map<string, Set<string>>();
    const size = 10000;
    for (let offset = 0; ; offset += size) {
      const rows = await getJobs({ limit: size, offset, excludeTrasferta: false, excludeMatching: false });
      for (const row of rows) {
        const code = catalogCode(row.JobNo);
        if (!code) continue;
        const customerCode = catalogCode(row["Customer Code"]);
        const customerName = String(row["Customer Name"] ?? "").trim();
        let job = jobs.get(code);
        if (!job) {
          job = { code, customerCode, customerName, lines: [], conflict: false };
          jobs.set(code, job);
          lineKeys.set(code, new Set());
        } else {
          if (customerCode && job.customerCode && customerCode !== job.customerCode) job.conflict = true;
          if (!customerCode && customerName && job.customerName && searchKey(customerName) !== searchKey(job.customerName)) job.conflict = true;
          if (!job.customerCode) job.customerCode = customerCode;
          if (!job.customerName) job.customerName = customerName;
        }
        const resource = catalogCode(row["Resource No"]);
        const line: CatalogLine = { task: String(row.JobTaskNo ?? "").trim(), row: String(row.JobPlanNo ?? "").trim(),
          description: String(row["Plan Description"] ?? "").trim(), resources: resource ? [resource] : [] };
        const key = [line.task, line.row, line.description].join("|");
        if ((line.description || (line.task && line.row)) && !lineKeys.get(code)!.has(key)) {
          lineKeys.get(code)!.add(key);
          job.lines.push(line);
        } else if (resource) {
          const existing = job.lines.find(l => [l.task, l.row, l.description].join("|") === key);
          if (existing && !existing.resources?.includes(resource)) existing.resources = [...(existing.resources ?? []), resource];
        }
      }
      if (rows.length < size) break;
    }
    return jobs;
  })().catch(error => { cache = null; throw error; });
  return cache;
}

export function useSharedJobCatalog() {
  const [catalog, setCatalog] = useState<Map<string, CatalogJob> | null>(null);
  const [error, setError] = useState(false);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let active = true;
    setError(false);
    loadSharedJobCatalog().then(data => { if (active) setCatalog(data); })
      .catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [version]);
  return { catalog, error, retry: () => setVersion(v => v + 1) };
}
export function searchCatalog(catalog: Map<string, CatalogJob>, query: string, limit = 100): CatalogJob[] {
  const q = searchKey(query);
  if (!q) return [];
  const found: CatalogJob[] = [];
  for (const job of catalog.values()) {
    if (searchKey([job.code, job.customerCode, job.customerName, ...job.lines.map(l => l.description)].join(" ")).includes(q)) {
      found.push(job);
      if (found.length >= limit) break;
    }
  }
  return found;
}
