import { useEffect, useMemo, useState } from "react";
import { getMembers, getTasks, getTodos } from "./api";
import type { Member, Task, TodoItem } from "./types";
import type { AppTaskRoute } from "../appTaskRoutes";
import CalendarPage from "./pages/CalendarPage";
import AssistedPlanningPage from "./AssistedPlanningPage";
import ProgressPage, { type PlanningJob } from "./pages/ProgressPage";
import TaskCreatePage from "./TaskCreatePage";
import TaskManagePage from "./TaskManagePage";
import TaskFromJobModal from "./TaskFromJobModal";
import TaskResourceViewPage from "./TaskResourceViewPage";
import TodosPage from "./pages/TodosPage";
import StatsPage from "./pages/StatsPage";
import TeamPage from "./pages/TeamPage";
import TasksDbPage from "./pages/TasksDbPage";
import { useSharedJobCatalog } from "./lib/sharedJobCatalog";
import { isMariaVerzotto, mariaTaskScope } from "./lib/activityScope";



type AppRoute = AppTaskRoute | "nuovo-task";
const LEGACY_TO_ROUTE: Record<string, AppRoute> = {
  manage: "calendario", "job-progress": "avanzamento", todo: "todo",
  jobs: "avanzamento", stats: "statistiche", team: "team", database: "database", create: "nuovo-task"
};
const TITLES: Record<AppRoute, string> = {
  calendario: "Calendario",
  pianificazione: "Pianificazione assistita",
  avanzamento: "Avanzamento",
  todo: "Todo",
  statistiche: "Statistiche",
  team: "Team",
  database: "Database task",
  "calendario-classico": "Calendario classico",
  "nuovo-task": "Nuovo task"
};

export default function EmbeddedAppTask({ route, onNavigate }: {
  route: AppRoute;
  onNavigate: (route: AppRoute) => void;
}) {
  const navigate = onNavigate;
  const [tasks, setTasks] = useState<Task[]>([]);
  const [todos, setTodos] = useState<TodoItem[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [loading, setLoading] = useState(true);
  const { catalog, error: catalogError } = useSharedJobCatalog();
  const membersById = useMemo(() => new Map(members.map(m => [m.id, m])), [members]);
  const scoped = useMemo(() => {
    const visible: Task[] = [], hidden = new Set<string>();
    let unknown = 0;
    for (const task of tasks) {
      const scope = mariaTaskScope(task, membersById, catalog);
      if (scope === "bi" || scope === "unrestricted") visible.push(task);
      else { hidden.add(task.id); if (scope === "unknown") unknown++; }
    }
    return { visible, hidden, unknown };
  }, [tasks, membersById, catalog]);
  const updateScopedTasks = (next: Task[]) => setTasks(previous => [
    ...next, ...previous.filter(task => scoped.hidden.has(task.id))
  ]);
  const scopedTodos = useMemo(() => {
    const visible: TodoItem[] = [], hidden = new Set<string>();
    for (const todo of todos) {
      const member = todo.resourceId ? membersById.get(todo.resourceId) : undefined;
      const scope = isMariaVerzotto(member) ? mariaTaskScope({ id: todo.id, assigneeId: todo.resourceId,
        commessa: todo.commessa || "", description: todo.description || todo.title, client: todo.client || "",
        hours: 0, status: "todo" }, membersById, catalog) : "unrestricted";
      if (scope === "bi" || scope === "unrestricted") visible.push(todo); else hidden.add(todo.id);
    }
    return { visible, hidden };
  }, [todos, membersById, catalog]);
  const updateScopedTodos = (next: TodoItem[]) => setTodos(previous => [
    ...next, ...previous.filter(todo => scopedTodos.hidden.has(todo.id))
  ]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedJob, setSelectedJob] = useState<PlanningJob | null>(null);
  const [resourceView, setResourceView] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    const memberId = params.get("memberId") || params.get("member");
    return {
      enabled: params.get("view") === "resource" && !!memberId,
      memberId: memberId ?? "",
      start: params.get("start"),
      end: params.get("end")
    };
  });

  useEffect(() => {
    (async () => {
      try {
        const [t, m, td] = await Promise.all([getTasks(), getMembers(), getTodos()]);
        setTasks(t);
        setMembers(m);
        setTodos(td);
      } catch (err) {
        setLoadError(err instanceof Error ? err.message : "Errore di caricamento dati");
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const goLegacy = (page: string) => navigate(LEGACY_TO_ROUTE[page] ?? "calendario");

  if (loading) {
    return (
      <div className="ui-shell" style={{ alignItems: "center", justifyContent: "center" }}>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 12, color: "#5E6B78" }}>
          <div className="ui-brand-mark">BI</div>
          Caricamento dati…
        </div>
      </div>
    );
  }

  if (resourceView.enabled) {
    return (
      <TaskResourceViewPage
        tasks={scoped.visible}
        members={members}
        memberId={resourceView.memberId}
        initialStart={resourceView.start}
        initialEnd={resourceView.end}
        onBack={() => {
          const url = new URL(window.location.href);
          ["view", "memberId", "member", "start", "end", "public"].forEach((key) => url.searchParams.delete(key));
          window.history.replaceState({}, "", url);
          setResourceView({ enabled: false, memberId: "", start: null, end: null });
          onNavigate("calendario");
        }}
      />
    );
  }

  const isNew = route !== "calendario-classico" && route !== "nuovo-task";


  let content: JSX.Element;
  switch (route) {
    case "pianificazione":
      content = <AssistedPlanningPage tasks={scoped.visible} members={members} onTasksUpdate={updateScopedTasks} onCalendar={() => navigate("calendario")} />;
      break;
    case "calendario":
      content = <CalendarPage tasks={scoped.visible} members={members} onTasksUpdate={updateScopedTasks} />;
      break;
    case "avanzamento":
      content = <ProgressPage tasks={scoped.visible} onCreateTaskFromJob={setSelectedJob} />;
      break;
    case "todo":
      content = <TodosPage todos={scopedTodos.visible} members={members} onTodosUpdate={updateScopedTodos} />;
      break;
    case "statistiche":
      content = <StatsPage tasks={scoped.visible} members={members} />;
      break;
    case "team":
      content = <TeamPage tasks={scoped.visible} members={members} onMembersUpdate={setMembers} onTasksUpdate={updateScopedTasks} />;
      break;
    case "database":
      content = <TasksDbPage tasks={scoped.visible} members={members} onTasksUpdate={updateScopedTasks} />;
      break;
    case "nuovo-task":
      content = (
        <TaskCreatePage
          members={members}
          onTaskCreated={(task) => { setTasks((prev) => [task, ...prev]); navigate("calendario"); }}
          onSwitchPage={() => navigate("team")}
        />
      );
      break;
    case "calendario-classico":
    default:
      content = <TaskManagePage tasks={scoped.visible} members={members} onTasksUpdate={updateScopedTasks} onMembersUpdate={setMembers} onSwitchPage={goLegacy} />;
  }

  return (
    <div className="ui-shell">
      <main className={`ui-content${isNew ? "" : " ui-legacy"}`}>
        {scoped.unknown > 0 && <div style={{ padding: "12px 28px 0" }}>
          <div className="ui-alert">Maria Verzotto · {scoped.unknown} task senza un gruppo risorse NAV univoco. Esclusi dai conteggi BI fino alla verifica della riga.</div>
        </div>}
        {catalogError && <div style={{ padding: "12px 28px 0" }}><div className="ui-alert error">Catalogo NAV non disponibile. Le attività BI di Maria richiedono la verifica del gruppo risorse.</div></div>}
        {loadError && (
          <div style={{ padding: "16px 28px 0" }}>
            <div className="ui-alert error" role="alert">Impossibile caricare tutti i dati: {loadError}</div>
          </div>
        )}
        {content}
      </main>
      {selectedJob && (
        <TaskFromJobModal
          job={selectedJob}
          members={members}
          onTaskCreated={(task) => { setTasks((prev) => [task, ...prev]); setSelectedJob(null); }}
          onClose={() => setSelectedJob(null)}
        />
      )}
    </div>
  );
}
