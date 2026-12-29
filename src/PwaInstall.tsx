import { useEffect, useState } from "react";

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}
function isStandalone() {
  return window.matchMedia("(display-mode: standalone)").matches
    || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

export function usePwaInstall() {
  const [prompt, setPrompt] = useState<InstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(isStandalone);
  useEffect(() => {
    const media = window.matchMedia("(display-mode: standalone)");
    const onPrompt = (event: Event) => {
      if (!window.matchMedia("(max-width: 700px)").matches) return;
      event.preventDefault();
      setPrompt(event as InstallPromptEvent);
    };
    const onInstalled = () => { setInstalled(true); setPrompt(null); };
    const updateDisplayMode = () => setInstalled(isStandalone());
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    media.addEventListener("change", updateDisplayMode);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
      media.removeEventListener("change", updateDisplayMode);
    };
  }, []);
  const install = async () => {
    if (!prompt) return false;
    try {
      await prompt.prompt();
      const choice = await prompt.userChoice;
      if (choice.outcome === "accepted") setInstalled(true);
      return choice.outcome === "accepted";
    } catch { return false; }
    finally { setPrompt(null); }
  };
  return { installed, canPrompt: !!prompt, install };
}

export default function PwaInstall({ controller }: { controller: ReturnType<typeof usePwaInstall> }) {
  const [showHelp, setShowHelp] = useState(false);
  if (controller.installed) return null;
  return <div className="pwa-install">
    <button className="pwa-install-button" type="button" aria-expanded={showHelp}
      onClick={async () => {
        if (controller.canPrompt && await controller.install()) { setShowHelp(false); return; }
        setShowHelp(v => !v);
      }}>Installa app</button>
    {showHelp && <div className="pwa-install-help" role="status">
      <strong>Aggiungi Activity Hub alla schermata Home</strong>
      <p>Android: apri il menu di Chrome (⋮) e scegli Installa app o Aggiungi a schermata Home.</p>
      <p>iPhone: in Safari tocca Condividi → Aggiungi alla schermata Home.</p>
      <p>È necessaria la connessione internet per utilizzare i dati aziendali.</p>
    </div>}
  </div>;
}
