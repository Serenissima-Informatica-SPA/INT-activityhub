export const APP_TASK_PAGES = [
  { route: "calendario", label: "Calendario AppTask" },
  { route: "pianificazione", label: "Pianificazione assistita" },
  { route: "avanzamento", label: "Avanzamento AppTask" },
  { route: "todo", label: "Todo" },
  { route: "statistiche", label: "Statistiche" },
  { route: "team", label: "Team" },
  { route: "database", label: "Database task" },
] as const;
export type AppTaskRoute = typeof APP_TASK_PAGES[number]["route"] | "calendario-classico";
