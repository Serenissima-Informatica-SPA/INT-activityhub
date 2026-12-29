export type TeamGroup = "BI" | "CRM" | "DEV" | "CONSULENTI HBO" | "CONSULENTI PMI (S)" | "CONSULENTI PMI (P)" | "MES";

export const TEAM_MEMBERS: Record<TeamGroup, string[]> = {
  BI: ["Lotta Giorgia", "Favero Matteo", "Stocco Alberto", "Vita Anna", "Verzotto Maria"],
  CRM: ["Mason Mauro", "Padovan Matteo", "Micheletto Nicola"],
  DEV: ["Albanese Lorenzo", "Brigo Matteo", "Brotto Fabio", "Cecchin Chiara", "Cestaro Luca", "Dian Enrico", "Luise Alessandro", "Marino Daniele", "Verzotto Maria", "Rampazzo Lisa", "Sarto Michele", "Omodei Cesare"],
  "CONSULENTI HBO": ["Agostini Nicolò", "Corato Cinzia", "Lovo Ilaria", "Messina Angela", "Modolo Meri", "Toncelli Michele", "Villani Riccardo", "Vivoda Fabio"],
  "CONSULENTI PMI (S)": ["Aquilino Graziano", "Maso Giuliano", "Pandolfo Piero", "Prando Gloria", "Rossi Michela", "Stramazzo Andrea", "Turcato Luca", "Zanetti Paolo"],
  "CONSULENTI PMI (P)": ["Coletta Alberto", "Martignago Vanni", "Nardo Fabio", "Rosina Federico", "Russo Michelangelo", "Salerno Silvio", "Vecchio Fabrizio Salvatore"],
  MES: ["Remonato Enrico"]
};

// Personal NAV resource numbers, distinct from the service codes on job lines.
export const TEAM_RESOURCE_NOS: Record<string, string> = {
  "Mason Mauro": "MASMAU", "Micheletto Nicola": "MICNIC", "Padovan Matteo": "PADMAT",
  "Lotta Giorgia": "LOTGIO", "Vita Anna": "VITANN", "Verzotto Maria": "VERMAR",
  "Favero Matteo": "FAVMAT", "Stocco Alberto": "STOALB"
};

export function teamNameKey(value: unknown): string {
  return String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(Boolean).sort().join(" ");
}

export function canonicalTeamNameKey(value: unknown): string {
  const key = teamNameKey(value);
  const matches = Object.entries(TEAM_RESOURCE_NOS).filter(([name, no]) =>
    teamNameKey(name) === key || teamNameKey(no) === key);
  return matches.length === 1 ? teamNameKey(matches[0][0]) : key;
}

/** Resolve short AppTask names only when the group has a single matching person. */
export function resolveTeamMemberName(value: unknown, group?: TeamGroup): string | undefined {
  const key = canonicalTeamNameKey(value);
  if (!key) return undefined;
  const names = group ? TEAM_MEMBERS[group] : Object.values(TEAM_MEMBERS).flat();
  const exact = names.filter(name => canonicalTeamNameKey(name) === key);
  if (exact.length === 1) return exact[0];
  const parts = key.split(" ");
  const matches = names.filter(name => {
    const full = teamNameKey(name).split(" ");
    if (parts.length === 1) return full.includes(parts[0]);
    if (parts.length !== 2 || full.length !== 2) return false;
    return parts.every(part => full.some(word => word === part || (part.length === 1 && word.startsWith(part))))
      && parts[0] !== parts[1];
  });
  return matches.length === 1 ? matches[0] : undefined;
}

export function teamGroupForName(value: unknown): TeamGroup | undefined {
  const key = teamNameKey(value);
  if (!key) return undefined;
  const groups = (Object.keys(TEAM_MEMBERS) as TeamGroup[]).filter(group => TEAM_MEMBERS[group].some(name =>
    teamNameKey(name) === key || (TEAM_RESOURCE_NOS[name] && teamNameKey(TEAM_RESOURCE_NOS[name]) === key)));
  return groups.length === 1 ? groups[0] : undefined;
}
