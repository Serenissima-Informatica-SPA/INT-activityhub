import { useId, useRef, useState } from "react";

type NavItem<T extends string> = { id: T; label: string };
const shortLabels: Record<string, string> = {
  "activity-calendar": "Risorse",
  "group-analysis": "Gruppi",
  "apptask-calendario": "Calendario",
  "apptask-todo": "Todo"
};

export default function HubNavigation<T extends string>({
  items, page, onNavigate
}: { items: NavItem<T>[]; page: T; onNavigate: (id: T) => void }) {
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const menuButton = useRef<HTMLButtonElement>(null);
  const selected = items.find(item => item.id === page);
  const quickIds = items.some(item => item.id === "apptask-calendario")
    ? ["activity-calendar", "apptask-calendario", "apptask-todo"]
    : ["activity-calendar", "group-analysis"];
  const quick = quickIds.map(id => items.find(item => item.id === id)).filter((item): item is NavItem<T> => !!item);
  const navigate = (id: T) => { setOpen(false); onNavigate(id); };

  return <nav className="activity-hub-nav" aria-label="Pagine principali">
    <div className="hub-desktop-nav">
      {items.map(item => <button key={item.id} type="button" className={page === item.id ? "active" : ""}
        aria-current={page === item.id ? "page" : undefined} onClick={() => navigate(item.id)}>{item.label}</button>)}
    </div>
    <div className="hub-mobile-nav" onKeyDown={e => {
      if (e.key === "Escape" && open) { setOpen(false); menuButton.current?.focus(); }
    }}>
      <div className="hub-mobile-header">
        <img src={(import.meta.env?.BASE_URL ?? "/") + "icons/icon-192.png"} alt="" width="34" height="34" />
        <div className="hub-mobile-title"><strong>Activity Hub</strong><span>{selected?.label || "Nuovo task"}</span></div>
        <button ref={menuButton} type="button" className="hub-menu-toggle" aria-expanded={open} aria-controls={menuId}
          onClick={() => setOpen(v => !v)}>{open ? "Chiudi" : "Menu"} <span aria-hidden="true">{open ? "×" : "☰"}</span></button>
      </div>
      <div className="hub-quick-nav" aria-label="Accessi rapidi">
        {quick.map(item => <button key={item.id} type="button" className={page === item.id ? "active" : ""}
          aria-current={page === item.id ? "page" : undefined} onClick={() => navigate(item.id)}>{shortLabels[item.id] || item.label}</button>)}
      </div>
      <div id={menuId} className="hub-mobile-menu" hidden={!open}>
        {items.map(item => <button key={item.id} type="button" className={page === item.id ? "active" : ""}
          aria-current={page === item.id ? "page" : undefined} onClick={() => navigate(item.id)}>{item.label}</button>)}
      </div>
    </div>
  </nav>;
}
