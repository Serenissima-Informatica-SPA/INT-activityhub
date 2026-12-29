import { useMemo, useState } from "react";
import type { Member, Task } from "./types";
import type { Reconciliation } from "./lib/zdtReconciliation";
import { buildCapacityWeek, type WeekSegment } from "./lib/weekCapacity";
import { fmtNum, parseDate } from "./lib/planning";
import type { CatalogJob } from "./lib/sharedJobCatalog";
import type { ZdtDisplayItem } from "./lib/zdtTimeline";

const labels: Record<WeekSegment["kind"], string> = {
  confirmed: "Confermata ZDT", unconfirmed: "Da confermare ZDT", planned: "Pianificata ZDT",
  proposal: "Proposta AppTask", leave: "Assenza"
};
function clock(start: string, elapsed: number, pause: boolean, afterBreak = true) {
  const [h, m] = start.split(":").map(Number);
  const minutes = (Number.isFinite(h * 60 + m) ? h * 60 + m : 480) + Math.round(elapsed * 60)
    + (pause && (elapsed > 4 || (elapsed === 4 && afterBreak)) ? 60 : 0);
  return String(Math.floor(minutes / 60) % 24).padStart(2, "0") + ":" + String(minutes % 60).padStart(2, "0");
}

export default function WeeklyCapacityView({ members, tasks, result, monday, today, ready, catalog, onTask, onZdt }: {
  members: Member[]; tasks: Task[]; result: Reconciliation; monday: string; today: string; ready: boolean;
  catalog: Map<string, CatalogJob> | null; onTask: (id: string) => void; onZdt: (items: ZdtDisplayItem[]) => void;
}) {
  const [memberChoice, setMemberChoice] = useState("");
  const [startTime, setStartTime] = useState("08:00");
  const [pause, setPause] = useState(true);
  const [weekend, setWeekend] = useState(false);
  const memberId = members.some(m => m.id === memberChoice) ? memberChoice : members[0]?.id || "";
  const allDays = useMemo(() => buildCapacityWeek(result, tasks, memberId, monday, today, ready),
    [result, tasks, memberId, monday, today, ready]);
  const showWeekend = weekend || allDays.slice(5).some(d => d.work > 0 || d.leave > 0);
  const days = showWeekend ? allDays : allDays.slice(0, 5);
  const maxHours = Math.max(8, ...days.map(d => Math.ceil(d.work + d.leave)));
  const scale = 52;
  const ticks = Array.from({ length: maxHours + 1 }, (_, i) => i);
  const select = (segment: WeekSegment) => {
    if (segment.zdt) onZdt([segment.zdt]);
    else if (segment.taskId) onTask(segment.taskId);
  };
  return <section className="week-capacity" aria-label="Capacità settimanale per risorsa">
    <div className="week-controls">
      <label>Risorsa
        <select value={memberId} onChange={e => setMemberChoice(e.target.value)}>
          {!members.length && <option value="">Nessuna risorsa</option>}
          {members.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
      </label>
      <label>Inizio indicativo
        <input type="time" value={startTime} onChange={e => { if (e.target.value) setStartTime(e.target.value); }} />
      </label>
      <label className="week-check"><input type="checkbox" checked={pause} onChange={e => setPause(e.target.checked)} /> Pausa 1 h dopo 4 h</label>
      <label className="week-check"><input type="checkbox" checked={showWeekend} disabled={allDays.slice(5).some(d => d.work > 0 || d.leave > 0)}
        onChange={e => setWeekend(e.target.checked)} /> Fine settimana</label>
    </div>
    <p className="week-note">Fasce orarie indicative, distribuite dalle durate disponibili. L’ordine dei blocchi non rappresenta gli orari effettivi di ZDT o AppTask.</p>
    {!ready && <p className="ui-alert error">ZDT non disponibile. La vista mostra solo le ore AppTask.</p>}
    {!memberId ? <p>Nessuna risorsa nel gruppo.</p> : <div className="week-scroll">
      <div className="week-grid" style={{ gridTemplateColumns: "76px repeat(" + days.length + ", minmax(145px, 1fr))", minWidth: 76 + days.length * 145 }}>
        <div className="week-head week-axis-head">Orario</div>
        {days.map(d => <div key={d.day} className={"week-head" + (d.day === today ? " week-today" : "")}>
          <strong>{parseDate(d.day).toLocaleDateString("it-IT", { weekday: "short", day: "numeric", month: "short" })}</strong>
          <span>{fmtNum(d.work, 2)} h lavoro · {fmtNum(d.capacity, 2)} h capacità</span>
          <span className={d.over > 0 ? "week-over" : d.free > 0 ? "week-free" : "week-full"}>
            {d.over > 0 ? "+" + fmtNum(d.over, 2) + " h oltre capacità" :
              d.free > 0 ? fmtNum(d.free, 2) + " h libere" : d.capacity ? "Giornata piena" : "Non lavorativo"}
          </span>
        </div>)}
        <div className="week-axis" style={{ height: maxHours * scale }}>
          {ticks.map(h => <span key={h} style={{ top: h * scale }}>
            {h === 4 && pause ? clock(startTime, h, pause, false) + "/" + clock(startTime, h, pause) : clock(startTime, h, pause)}
          </span>)}
        </div>
        {days.map(d => {
          let offset = 0;
          const used = d.work + d.leave;
          return <div key={d.day} className={"week-column" + (!d.capacity ? " week-off" : "")} style={{ height: maxHours * scale }}>
            {ticks.slice(0, -1).map(h => <div key={h} className="week-tick" style={{ top: h * scale, height: scale }} />)}
            {d.capacity > 0 && <div className="week-limit" style={{ top: d.capacity * scale }} />}
            {d.free > 0 && <div className="week-available" style={{ top: used * scale, height: d.free * scale }}>
              Libere · {fmtNum(d.free, 2)} h
            </div>}
            {d.segments.map(s => {
              const from = offset;
              offset += s.hours;
              const to = offset;
              const job = catalog?.get(s.job);
              const name = job && !job.conflict ? job.customerName : "";
              return <button key={s.id} className={"week-block week-" + s.kind}
                style={{ top: from * scale + 1, height: Math.max(5, s.hours * scale - 2) }}
                title={labels[s.kind] + " · " + s.job + " · " + s.description + " · " + fmtNum(s.hours, 2) + " h · fascia indicativa " + clock(startTime, from, pause) + "–" + clock(startTime, to, pause)}
                onClick={() => select(s)}>
                <strong>{fmtNum(s.hours, 2)} h · {labels[s.kind]}</strong>
                <span>{name || s.job || s.description}</span>
                {s.hours >= 1.5 && name && <span>{s.job}</span>}
              </button>;
            })}
          </div>;
        })}
      </div>
    </div>}
    {memberId && <div className="week-mobile-list" aria-label="Agenda settimanale">
      {days.map(d => {
        let offset = 0;
        return <article className={"week-mobile-day" + (d.day === today ? " week-mobile-today" : "")} key={d.day}>
          <header>
            <strong>{parseDate(d.day).toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "short" })}</strong>
            <span>{fmtNum(d.work, 2)} h lavoro · {fmtNum(d.capacity, 2)} h capacità</span>
            <span className={d.over > 0 ? "week-over" : d.free > 0 ? "week-free" : "week-full"}>
              {d.over > 0 ? "+" + fmtNum(d.over, 2) + " h oltre capacità" :
                d.free > 0 ? fmtNum(d.free, 2) + " h libere" : d.capacity ? "Giornata piena" : "Non lavorativo"}
            </span>
          </header>
          {d.segments.length === 0 && <p className="week-mobile-empty">Nessuna attività pianificata</p>}
          {d.segments.map(segment => {
            const from = offset;
            offset += segment.hours;
            const job = catalog?.get(segment.job);
            const name = job && !job.conflict ? job.customerName : "";
            return <button key={segment.id} type="button" className={"week-mobile-segment week-" + segment.kind}
              onClick={() => select(segment)}>
              <span className="week-mobile-segment-top"><strong>{fmtNum(segment.hours, 2)} h · {labels[segment.kind]}</strong>
                <span>{clock(startTime, from, pause)}–{clock(startTime, offset, pause)}</span></span>
              <strong>{name || segment.job || segment.description}</strong>
              {name && segment.job && <span>{segment.job}</span>}
              {segment.description && <span>{segment.description}</span>}
            </button>;
          })}
        </article>;
      })}
    </div>}
    <div className="week-legend">
      {(Object.keys(labels) as WeekSegment["kind"][]).map(k => <span key={k}><i className={"week-" + k} />{labels[k]}</span>)}
      <span><i className="week-available" />Ore libere</span>
    </div>
  </section>;
}
