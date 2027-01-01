import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// `base: "./"` keeps the build working from any GitHub Pages subpath
// (https://user.github.io/social-media-killer/) without extra config.
export default defineConfig({
  base: "./",
  // The build time is shown in Settings so one can check which APK is installed.
  define: { __APP_BUILD__: JSON.stringify(new Date().toISOString()) },
  plugins: [react()],
  build: {
    target: "es2020",
    chunkSizeWarningLimit: 2000,
  },
  server: {
    host: "127.0.0.1",
    port: 5173,
  },
});
