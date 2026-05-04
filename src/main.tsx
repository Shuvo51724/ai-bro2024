import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";

// When loaded on the Lovable editor preview host (id-preview--*.lovable.app),
// redirect visitors to the published URL so shared links work without a
// Lovable account. The editor itself loads the preview inside an iframe —
// skip the redirect in that case so editing keeps working.
(() => {
  if (typeof window === "undefined") return;
  const host = window.location.hostname;
  const isEditorPreview = /^id-preview--.*\.lovable\.app$/.test(host);
  const inIframe = window.self !== window.top;
  if (isEditorPreview && !inIframe) {
    const published = "https://ai-bro2024.lovable.app";
    const target =
      published + window.location.pathname + window.location.search + window.location.hash;
    window.location.replace(target);
    return;
  }
  createRoot(document.getElementById("root")!).render(<App />);
})();
