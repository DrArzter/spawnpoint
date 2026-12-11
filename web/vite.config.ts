import { createHash } from "node:crypto";
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

import { APPEARANCE_PALETTES } from "../contract/access";
import { enabledSkins } from "./src/skins/skin";

// Where the page may load scripts from (index.html, TelegramLogin, GoogleLogin).
const SCRIPT_ORIGINS = ["https://telegram.org", "https://oauth.telegram.org", "https://accounts.google.com"];

function scriptPolicy(html: string): string {
  const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((match) => `'sha256-${createHash("sha256").update(match[1]!).digest("base64")}'`);
  const policy = [`script-src 'self' ${[...inline, ...SCRIPT_ORIGINS].join(" ")}`, "object-src 'none'", "base-uri 'self'"].join("; ");
  return `<meta http-equiv="Content-Security-Policy" content="${policy}" />`;
}

export default defineConfig(({ mode }) => {
  // Checked here too, so a bad VITE_ENABLED_SKINS fails the build rather than the page.
  const skins = enabledSkins(loadEnv(mode, process.cwd(), "VITE_").VITE_ENABLED_SKINS);
  return {
    plugins: [
      react(),
      // index.html stamps the remembered face before the app loads; it may stamp only a face that is on.
      { name: "enabled-skins", transformIndexHtml: (html: string) => html.replace("__ENABLED_SKINS__", JSON.stringify(skins)) },
      // It stamps the remembered palette too, from the one list in the contract.
      { name: "palettes", transformIndexHtml: (html: string) => html.replace("__PALETTES__", JSON.stringify(APPEARANCE_PALETTES)) },
      // The built page runs only its own scripts, the sign-in providers' and the
      // inline theme script by its hash: an injected script tag does not run.
      { name: "script-policy", apply: "build", enforce: "post", transformIndexHtml: (html: string) => html.replace("<head>", `<head>\n    ${scriptPolicy(html)}`) },
    ],
    // The shared API contract lives beside the web app (../contract, review X2).
    server: { fs: { allow: [".", "../contract"] } },
    build: {
      outDir: "dist",
      emptyOutDir: true,
    },
  };
});
