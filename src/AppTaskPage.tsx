import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { AppTaskRoute } from "./appTaskRoutes";
import appStyles from "./apptask/App.css?inline";
import uiStyles from "./apptask/ui.css?inline";
import weekStyles from "./apptask/WeeklyCapacityView.css?inline";
import planningStyles from "./apptask/AssistedPlanningPage.css?inline";

const EmbeddedAppTask = lazy(() => import("./apptask/EmbeddedAppTask"));
type Route = AppTaskRoute | "nuovo-task";

export default function AppTaskPage({ route, onNavigate }: {
  route: Route;
  onNavigate: (route: Route) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [shadow, setShadow] = useState<ShadowRoot | null>(null);
  useEffect(() => {
    if (host.current) setShadow(host.current.shadowRoot || host.current.attachShadow({ mode: "open" }));
  }, []);
  return (
    <div ref={host}>
      {shadow && createPortal(
        <>
          <style>{appStyles}</style>
          <style>{uiStyles}</style>
          <style>{weekStyles}</style>
          <style>{planningStyles}</style>
          <style>{`:host { display: block; width: 100%; min-width: 0; color: #0f172a; font-family: system-ui, sans-serif; }
            .ui-shell { display: block; width: 100%; min-width: 0; min-height: calc(100vh - 100px); background: #f3f7fc; }
            .ui-content, .ui-page, .ui-legacy .page { width: 100%; min-width: 0; max-width: none; }
            .ui-page, .ui-legacy .page { box-sizing: border-box; }
            @media (min-width: 701px) {
              .ui-page, .ui-legacy .page { padding-left: 48px; padding-right: 48px; }
            }
          `}</style>
          <Suspense fallback={<p>Caricamento…</p>}>
            <EmbeddedAppTask route={route} onNavigate={onNavigate} />
          </Suspense>
        </>, shadow
      )}
    </div>
  );
}
