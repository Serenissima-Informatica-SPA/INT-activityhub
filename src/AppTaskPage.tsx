import "./AppTaskPage.css";

const APP_URL = "https://lotgio.github.io/INT-APPTASKBI-V2/#/avanzamento";

export default function AppTaskPage() {
  return (
    <section className="apptask-page" aria-label="AppTask BI">
      <header className="apptask-header">
        <h1>AppTask BI</h1>
        <a href={APP_URL} target="_blank" rel="noopener noreferrer">Apri in una nuova scheda</a>
      </header>
      <iframe
        className="apptask-frame"
        src={APP_URL}
        title="AppTask BI – Avanzamento"
        referrerPolicy="strict-origin-when-cross-origin"
      />
    </section>
  );
}
