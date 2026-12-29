import { canonicalTeamNameKey, type TeamGroup } from "./teamMembers";

type Row = Record<string, unknown>;
export const isMaria = (value: unknown) => canonicalTeamNameKey(value) === canonicalTeamNameKey("Verzotto Maria");

// Maria belongs to both teams; each activity belongs to exactly one team.
export function monitorGroupIncludes(row: Row, group: TeamGroup): boolean {
  if (!isMaria(row.Componente)) return true;
  return String(row["Gruppo risorse NAV"] ?? "").trim().toUpperCase() === group;
}

export function monitorPersonIncludes(row: Row, person: string, group: TeamGroup): boolean {
  return canonicalTeamNameKey(row.Componente) === canonicalTeamNameKey(person) && monitorGroupIncludes(row, group);
}

export function isUnclassifiedMaria(row: Row): boolean {
  return isMaria(row.Componente) && !["BI", "DEV"].includes(String(row["Gruppo risorse NAV"] ?? "").trim().toUpperCase());
}
