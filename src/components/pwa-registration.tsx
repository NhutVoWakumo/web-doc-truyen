"use client";

import { useEffect } from "react";

export type DeferredInstallPrompt = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

declare global {
  interface Window {
    __xianInstallPrompt?: DeferredInstallPrompt;
  }
}

export function PwaRegistration() {
  useEffect(() => {
    const announcePrompt = (event: Event) => {
      event.preventDefault();
      window.__xianInstallPrompt = event as DeferredInstallPrompt;
      window.dispatchEvent(new Event("xian-installable"));
    };
    const announceInstalled = () => {
      window.__xianInstallPrompt = undefined;
      window.dispatchEvent(new Event("xian-installed"));
    };

    window.addEventListener("beforeinstallprompt", announcePrompt);
    window.addEventListener("appinstalled", announceInstalled);
    if ("serviceWorker" in navigator) void navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => undefined);
    return () => {
      window.removeEventListener("beforeinstallprompt", announcePrompt);
      window.removeEventListener("appinstalled", announceInstalled);
    };
  }, []);

  return null;
}
