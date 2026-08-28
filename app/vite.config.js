import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const API = process.env.VITE_API_TARGET || "http://127.0.0.1:4000";

export default defineConfig({
  // app/ is the project root; app/public holds the generated payloads (docs/data + the engine) so
  // the dev app and the Pages build read byte-identical data — see tools/sync_app_public.mjs.
  root: ".",
  base: "./",
  publicDir: "public",
  plugins: [react()],
  server: {
    host: "0.0.0.0",
    port: Number(process.env.PORT || 5173),
    strictPort: false,
    // the browser only ever talks to this origin: /api is proxied to Express (no CORS, no
    // localhost URLs baked into client code), which is what the preview environment requires.
    proxy: { "/api": { target: API, changeOrigin: true } },
    allowedHosts: true,
  },
  build: {
    outDir: "../docs/app", emptyOutDir: true, target: "es2020", chunkSizeWarningLimit: 1200,
    // one file, no code-splitting: tools/tests/react.test.mjs executes this exact artefact inside
    // jsdom as a classic script, and it stays trivially cacheable on GitHub Pages.
    rollupOptions: {
      output: { format: "es", entryFileNames: "assets/index.js",
                assetFileNames: "assets/[name].[ext]", inlineDynamicImports: true },
    },
  },
  preview: { host: "0.0.0.0", allowedHosts: true, proxy: { "/api": { target: API, changeOrigin: true } } },
});
