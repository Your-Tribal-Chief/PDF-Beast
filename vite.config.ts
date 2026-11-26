import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// https://v2.tauri.app/start/frontend/vite/
export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: { port: 1420, strictPort: true, watch: { ignored: ["**/src-tauri/**"] } },
  build: {
    target: ["safari15", "chrome105"],
    sourcemap: false,
    chunkSizeWarningLimit: 2500,
  },
  worker: { format: "es" },
});
