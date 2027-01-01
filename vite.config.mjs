import { defineConfig } from "vite";
import { publicPages } from "./prerender.mjs";

// Keep SIWE and the HttpOnly login cookie on the page origin in development.
const proxy = { "/community/": "http://127.0.0.1:8787" };
export default defineConfig(({ mode, isPreview }) => ({
  plugins: [publicPages(mode)],
  appType: isPreview ? "mpa" : "spa",
  server: { proxy },
  preview: { proxy },
}));
