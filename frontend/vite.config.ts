import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";

export default defineConfig({
  // Read VITE_* env vars from repo root .env
  envDir: "..",
  plugins: [react()],
  resolve: {
    alias: {
      "@shared": path.resolve(__dirname, "../shared"),
    },
  },
  server: {
    port: 5173,
    fs: {
      // Allow importing shared types, schemas, and fixtures from ../shared
      allow: [".."],
    },
    // Proxy API calls to FastAPI so both localhost and Cloud Shell Web Preview work cleanly
    proxy: {
      "/api": "http://127.0.0.1:8000",
      "/health": "http://127.0.0.1:8000",
    },
  },
});
