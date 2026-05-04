import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { componentTagger } from "lovable-tagger";

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  server: {
    host: "::",
    port: 8080,
    hmr: {
      overlay: false,
    },
  },
  plugins: [react(), mode === "development" && componentTagger()].filter(Boolean),
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  build: {
    target: "es2020",
    cssCodeSplit: true,
    sourcemap: false,
    rollupOptions: {
      output: {
        // Only split libraries that are large AND known to be safe to isolate.
        // Do NOT split recharts/d3 or react/react-router — circular deps between
        // them cause "Cannot access '_' before initialization" TDZ errors in
        // production builds (white screen). Let Rollup chunk those automatically.
        manualChunks(id) {
          if (!id.includes("node_modules")) return;
          if (id.includes("@supabase")) return "supabase";
          if (id.includes("emoji-mart") || id.includes("@emoji-mart")) return "emoji";
          if (id.includes("framer-motion")) return "motion";
          if (id.includes("embla-carousel")) return "embla";
        },
      },
    },
  },
}));
