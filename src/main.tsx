import { createRoot } from "react-dom/client";
import { Capacitor } from "@capacitor/core";
import App from "./App";
import "./styles.css";

const container = document.getElementById("root");
if (container) {
  createRoot(container).render(<App />);
}

// Offline support: after the first visit the app (and the pose model) load
// without a network. Only in production builds, so dev stays fresh.
// The Android app loads its own copy of the files; a service worker there only
// gets in the way of updates.
if (import.meta.env.PROD && !Capacitor.isNativePlatform() && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register(new URL("sw.js", document.baseURI).href).catch(() => {
      /* offline install is optional */
    });
  });
}
