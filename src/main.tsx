import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";

const PUBLISHED_URL = "https://ai-bro2024.lovable.app";

/**
 * If we're on the Lovable editor preview host (id-preview--*.lovable.app)
 * and NOT inside the editor iframe, render a friendly "Redirecting…" card
 * and forward visitors to the published URL. This avoids ever showing a
 * blank page when someone shares the wrong link.
 */
const renderRedirectFallback = (target: string) => {
  const root = document.getElementById("root");
  if (!root) return;
  root.innerHTML = `
    <div style="min-height:100dvh;display:flex;align-items:center;justify-content:center;
                background:#0b0b14;color:#e6e6f0;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;
                padding:24px;">
      <div style="max-width:420px;width:100%;background:#13131f;border:1px solid #25253a;
                  border-radius:18px;padding:28px;text-align:center;
                  box-shadow:0 12px 40px -16px rgba(124,58,237,.45);">
        <div style="width:44px;height:44px;margin:0 auto 16px;border-radius:12px;
                    background:linear-gradient(135deg,#7c3aed,#a855f7);
                    display:flex;align-items:center;justify-content:center;font-weight:700;">CV</div>
        <h1 style="margin:0 0 6px;font-size:20px;font-weight:700;">Opening the live site…</h1>
        <p style="margin:0 0 18px;font-size:14px;color:#9b9bb3;">
          You opened the editor preview link. Redirecting you to the public app.
        </p>
        <a href="${target}"
           style="display:inline-block;padding:10px 18px;border-radius:10px;
                  background:linear-gradient(135deg,#7c3aed,#a855f7);color:white;
                  text-decoration:none;font-weight:600;font-size:14px;">
          Open ai-bro2024.lovable.app
        </a>
      </div>
    </div>`;
};

(() => {
  if (typeof window === "undefined") return;
  const host = window.location.hostname;
  const isEditorPreview = /^id-preview--.*\.lovable\.app$/.test(host);
  let inIframe = false;
  try { inIframe = window.self !== window.top; } catch { inIframe = true; }

  if (isEditorPreview && !inIframe) {
    const target =
      PUBLISHED_URL + window.location.pathname + window.location.search + window.location.hash;
    renderRedirectFallback(target);
    // Defer slightly so the fallback paints before the navigation kicks in.
    window.setTimeout(() => { window.location.replace(target); }, 50);
    return;
  }

  createRoot(document.getElementById("root")!).render(<App />);
})();
