import { defineConfig } from "vite";
// Keep SIWE and the HttpOnly login cookie on the page origin in development.
const proxy = { "/community/": "http://127.0.0.1:8787" };
export default defineConfig({ server: { proxy }, preview: { proxy } });
