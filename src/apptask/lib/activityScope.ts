import { canonicalTeamNameKey, resolveTeamMemberName } from "../../teamMembers";
import type { Member, Task } from "../types";
import type { CatalogJob, CatalogLine } from "./sharedJobCatalog";
import { isLeaveTask } from "./planning";

export const BI_RESOURCE_NO = "CGSSWPOW";
const code = (v: unknown) => String(v ?? "").trim().toUpperCase().replace(/^(\d+)\.0+$/, "$1");
const descriptionKey = (v: unknown) => String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  .toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim();

export function isMariaVerzotto(member?: Member): boolean {
  if (!member) return false;
  const name = resolveTeamMemberName(member.name, member.group === "bi" ? "BI" : member.group === "crm" ? "CRM" : undefined);
  return canonicalTeamNameKey(name ?? member.name) === canonicalTeamNameKey("Verzotto Maria");
}

export type ResourceScope = "bi" | "other" | "unknown";
export function activityResourceScope(catalog: Map<string, CatalogJob> | null | undefined, job: string,
  task?: string, row?: string, description?: string): ResourceScope {
  const lines = catalog?.get(code(job))?.lines;
  if (!lines?.length) return "unknown";
  let matches: CatalogLine[] = [];
  if (code(task) && code(row)) matches = lines.filter(l => code(l.task) === code(task) && code(l.row) === code(row));
  else if (descriptionKey(description)) {
    const key = descriptionKey(description);
    matches = lines.filter(l => descriptionKey(l.description) === key ||
      String(description ?? "").split(/[·|]/).some(part => descriptionKey(part) === descriptionKey(l.description)));
  }
  if (!matches.length) return "unknown";
  const resources = matches.flatMap(l => l.resources ?? []);
  if (!resources.length || matches.some(l => !l.resources?.length)) return "unknown";
  const bi = resources.some(r => code(r) === BI_RESOURCE_NO);
  const other = resources.some(r => code(r) !== BI_RESOURCE_NO);
  return bi && other ? "unknown" : bi ? "bi" : "other";
}

export function mariaTaskScope(task: Task, members: Map<string, Member>, catalog: Map<string, CatalogJob> | null): ResourceScope | "unrestricted" {
  if (!task.assigneeId || !isMariaVerzotto(members.get(task.assigneeId)) || isLeaveTask(task)) return "unrestricted";
  return activityResourceScope(catalog, task.commessa, undefined, undefined, task.description);
}
