import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { supabase } from "./supabaseClient";
import "./AuthGate.css";
import ActivityCalendarPage from "./ActivityCalendarPage";
import GroupAnalysisPage from "./GroupAnalysisPage";
import JobProgressPage from "./JobProgressPage";
import AppTaskPage from "./AppTaskPage";
import type { Task } from "./types";
import "./App.css";

type PageId = "activity-calendar" | "group-analysis" | "job-progress" | "apptask-bi";
const APPTASK_OWNER_EMAIL = "giorgia.lotta@serinf.it";
const PAGE_ITEMS: { id: PageId; label: string }[] = [
  { id: "activity-calendar", label: "Monitor risorse" },
  { id: "group-analysis", label: "Monitor gruppi" },
  { id: "job-progress", label: "Avanzamento commesse" },
  { id: "apptask-bi", label: "AppTask BI" },
];

function HubApp({ scope, verifiedEmail }: { scope: AccessScope; verifiedEmail: string }) {
  const canViewAppTask = scope === "all" && verifiedEmail.trim().toLowerCase() === APPTASK_OWNER_EMAIL;
  const visiblePages = PAGE_ITEMS.filter((item) =>
    (scope !== "DEV" || item.id === "activity-calendar" || item.id === "group-analysis") &&
    (item.id !== "apptask-bi" || canViewAppTask)
  );
  const pageStorageKey = `activityhub:last-page:${scope}`;
  const scrollStorageKey = (pageId: PageId) => `activityhub:scroll:${scope}:${pageId}`;
  const [page, setPage] = useState<PageId>(() => {
    try {
      const stored = (localStorage.getItem(pageStorageKey) ?? sessionStorage.getItem(pageStorageKey)) as PageId | null;
      if (stored && visiblePages.some((item) => item.id === stored)) return stored;
    } catch { /* sessionStorage can be unavailable in restricted browser contexts */ }
    return "activity-calendar";
  });
  const [visitedPages, setVisitedPages] = useState<Set<PageId>>(() => new Set([page]));
  const scrollPositions = useRef<Partial<Record<PageId, number>>>({});
  const tasks: Task[] = [];

  const switchPage = (nextPage: PageId) => {
    if (!visiblePages.some((item) => item.id === nextPage)) return;
    try {
      const currentScroll = window.scrollY;
      scrollPositions.current[page] = currentScroll;
      localStorage.setItem(scrollStorageKey(page), String(currentScroll));
      localStorage.setItem(pageStorageKey, nextPage);
    } catch { /* Keep navigation working when sessionStorage is unavailable */ }
    setVisitedPages((previous) => new Set(previous).add(nextPage));
    setPage(nextPage);
  };

  useEffect(() => {
    try {
      const saved = Number(localStorage.getItem(scrollStorageKey(page)) || sessionStorage.getItem(scrollStorageKey(page)) || 0);
      scrollPositions.current[page] = Number.isFinite(saved) ? saved : 0;
    } catch { /* Use the in-memory position when sessionStorage is unavailable */ }

    const savedPosition = scrollPositions.current[page] || 0;
    const frame = window.requestAnimationFrame(() => window.scrollTo(0, savedPosition));
    const delayedRestore = window.setTimeout(() => window.scrollTo(0, savedPosition), 120);
    return () => {
      window.cancelAnimationFrame(frame);
      window.clearTimeout(delayedRestore);
    };
  }, [page, scope]);

  useEffect(() => {
    const saveScroll = () => {
      const position = window.scrollY;
      scrollPositions.current[page] = position;
      try { localStorage.setItem(scrollStorageKey(page), String(position)); }
      catch { /* Keep the in-memory position when sessionStorage is unavailable */ }
    };
    window.addEventListener("scroll", saveScroll, { passive: true });
    return () => window.removeEventListener("scroll", saveScroll);
  }, [page, scope]);

  return (
    <>
      <nav className="activity-hub-nav" aria-label="Pagine principali">
        {visiblePages.map((item) => (
          <button
            key={item.id}
            type="button"
            className={page === item.id ? "active" : ""}
            aria-current={page === item.id ? "page" : undefined}
            onClick={() => switchPage(item.id)}
          >
            {item.label}
          </button>
        ))}
      </nav>
      {visitedPages.has("activity-calendar") && (
        <div className="activity-hub-page" hidden={page !== "activity-calendar"}>
          <ActivityCalendarPage lockedGroup={scope === "DEV" ? "DEV" : undefined} />
        </div>
      )}
      {visitedPages.has("group-analysis") && (
        <div className="activity-hub-page" hidden={page !== "group-analysis"}>
          <GroupAnalysisPage lockedGroup={scope === "DEV" ? "DEV" : undefined} />
        </div>
      )}
      {canViewAppTask && visitedPages.has("apptask-bi") && (
        <div className="activity-hub-page" hidden={page !== "apptask-bi"}><AppTaskPage /></div>
      )}
      {scope === "all" && visitedPages.has("job-progress") && (
        <div className="activity-hub-page" hidden={page !== "job-progress"}>
          <JobProgressPage
            tasks={tasks}
            onSwitchPage={() => switchPage("activity-calendar")}
          />
        </div>
      )}
    </>
  );
}

type GateState = "loading" | "signed-out" | "checking" | "set-password" | "ready" | "denied";
type AccessScope = "all" | "DEV";

function isPasswordSetupLink() {
  const hash = new URLSearchParams(window.location.hash.slice(1));
  const type = hash.get("type");
  return new URLSearchParams(window.location.search).get("mode") === "set-password"
    || type === "invite"
    || type === "recovery";
}

function clearAuthLinkParameters() {
  window.history.replaceState({}, document.title, window.location.pathname);
}

export default function App() {
  const initialPasswordFlow = isPasswordSetupLink();
  const [gate, setGate] = useState<GateState>("loading");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const passwordFlowRef = useRef(initialPasswordFlow);
  const verifiedAccessRef = useRef<{ userId: string; scope: AccessScope } | null>(null);
  const [busy, setBusy] = useState(false);
  const [accessScope, setAccessScope] = useState<AccessScope>("all");
  const [verifiedEmail, setVerifiedEmail] = useState("");

  const markPasswordFlow = (active: boolean) => {
    passwordFlowRef.current = active;
  };

  useEffect(() => {
    if (!supabase) {
      setGate("denied");
      setError("Configurazione autenticazione mancante.");
      return;
    }

    let alive = true;
    const verify = async (session: any, forcePasswordSetup = false) => {
      if (!session?.user) {
        if (alive) {
          verifiedAccessRef.current = null;
          setVerifiedEmail("");
          setAccessScope("all");
          if (forcePasswordSetup) {
            markPasswordFlow(false);
            clearAuthLinkParameters();
            setError("Il link non è valido o è scaduto. Richiedi un nuovo link di invito o recupero password.");
          }
          setGate("signed-out");
        }
        return;
      }

      if (forcePasswordSetup || passwordFlowRef.current) {
        if (alive) setGate("set-password");
        return;
      }

      const alreadyVerified = verifiedAccessRef.current?.userId === session.user.id;
      if (alive && !alreadyVerified) setGate("checking");
      const { data, error: accessError } = await supabase
        .from("activityhub_access")
        .select("user_id,access_scope")
        .eq("user_id", session.user.id)
        .maybeSingle();

      if (!alive) return;
      if (accessError || !data) {
        await supabase.auth.signOut();
        setAccessScope("all");
        setVerifiedEmail("");
        setGate("denied");
        setError(accessError
          ? "Non riesco a verificare l’abilitazione dell’account."
          : "Account non ancora abilitato. Contatta l’amministratore del sito.");
        return;
      }

      const scope = data.access_scope === "DEV" ? "DEV" : "all";
      verifiedAccessRef.current = { userId: session.user.id, scope };
      setAccessScope(scope);
      setVerifiedEmail((session.user.email || "").trim().toLowerCase());
      setError("");
      setGate("ready");
    };

    const initialFlow = initialPasswordFlow;
    supabase.auth.getSession().then(({ data }) => {
      void verify(data.session, initialFlow);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      // Il rinnovo silenzioso del token non cambia l'utente né il suo ambito.
      // Non riaprire il gate: smonterebbe HubApp e azzererebbe la vista corrente.
      if (event === "TOKEN_REFRESHED") return;
      const forcePasswordSetup = event === "PASSWORD_RECOVERY" || isPasswordSetupLink();
      if (forcePasswordSetup) markPasswordFlow(true);
      window.setTimeout(() => {
        void verify(session, forcePasswordSetup);
      }, 0);
    });

    return () => {
      alive = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  const signIn = async (event: FormEvent) => {
    event.preventDefault();
    if (!supabase) return;
    setBusy(true);
    setError("");
    setNotice("");
    const { error: signInError } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    if (signInError) {
      setError("Email o password non validi.");
      setGate("signed-out");
    }
    setBusy(false);
  };

  const requestPasswordLink = async () => {
    if (!supabase) return;
    if (!email.trim()) {
      setError("Inserisci prima la tua email aziendale.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    const redirectTo = `${window.location.origin}${window.location.pathname}?mode=set-password`;
    const { error: resetError } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo });
    if (resetError) {
      setError("Non riesco a inviare il link. Riprova o contatta l’amministratore.");
    } else {
      setNotice("Se l’account esiste, riceverai un’email con il link per impostare una nuova password.");
    }
    setBusy(false);
  };

  const savePassword = async (event: FormEvent) => {
    event.preventDefault();
    if (!supabase) return;
    if (password.length < 8) {
      setError("La password deve contenere almeno 8 caratteri.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Le due password non coincidono.");
      return;
    }

    setBusy(true);
    setError("");
    const { error: updateError } = await supabase.auth.updateUser({ password });
    if (updateError) {
      setError("Non riesco a impostare la password. Il link potrebbe essere scaduto: richiedine uno nuovo.");
      setBusy(false);
      return;
    }

    setNotice("Password impostata. Ora puoi accedere con email e password, anche da una finestra in incognito.");
    setPassword("");
    setConfirmPassword("");
    clearAuthLinkParameters();
    await supabase.auth.signOut();
    markPasswordFlow(false);
    setGate("signed-out");
    setBusy(false);
  };

  if (gate === "ready") {
    return <><div className="auth-topbar"><span>Accesso effettuato</span><button className="auth-logout" onClick={() => void supabase?.auth.signOut()}>Esci</button></div><HubApp key={accessScope + ":" + verifiedEmail} scope={accessScope} verifiedEmail={verifiedEmail} /></>;
  }

  if (gate === "loading" || gate === "checking") {
    return <div className="auth-screen"><div className="auth-card"><div className="auth-brand">Activity Hub</div><p>Verifica accesso…</p></div></div>;
  }

  if (gate === "set-password") {
    return (
      <div className="auth-screen">
        <form className="auth-card" onSubmit={savePassword}>
          <div className="auth-brand">Serenissima Informatica</div>
          <h1>Imposta la password</h1>
          <p>Scegli una password personale. Dopo potrai accedere con la tua email anche da un altro browser o in incognito.</p>
          {error && <div className="auth-message" role="alert">{error}</div>}
          <div className="auth-field">
            <label htmlFor="activityhub-new-password">Nuova password</label>
            <input id="activityhub-new-password" type="password" autoComplete="new-password" minLength={8} required value={password} onChange={e => setPassword(e.target.value)} />
          </div>
          <div className="auth-field">
            <label htmlFor="activityhub-confirm-password">Conferma password</label>
            <input id="activityhub-confirm-password" type="password" autoComplete="new-password" minLength={8} required value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} />
          </div>
          <button className="auth-submit" disabled={busy}>{busy ? "Salvataggio…" : "Salva password"}</button>
        </form>
      </div>
    );
  }

  return (
    <div className="auth-screen">
      <form className="auth-card" onSubmit={signIn}>
        <div className="auth-brand">Serenissima Informatica</div>
        <h1>Accedi ad Activity Hub</h1>
        <p>Inserisci le credenziali personali abilitate dall’amministratore.</p>
        {error && <div className="auth-message" role="alert">{error}</div>}
        {notice && <div className="auth-notice" role="status">{notice}</div>}
        <div className="auth-field">
          <label htmlFor="activityhub-email">Email aziendale</label>
          <input id="activityhub-email" type="email" autoComplete="username" required value={email} onChange={e => setEmail(e.target.value)} />
        </div>
        <div className="auth-field">
          <label htmlFor="activityhub-password">Password</label>
          <input id="activityhub-password" type="password" autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)} />
        </div>
        <button className="auth-submit" disabled={busy}>{busy ? "Accesso…" : "Accedi"}</button>
        <button className="auth-link" type="button" disabled={busy} onClick={() => void requestPasswordLink()}>
          Password dimenticata o da impostare?
        </button>
      </form>
    </div>
  );
}

