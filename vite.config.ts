// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";

export default defineConfig({
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
  // The default "cloudflare-module" preset only does per-request SSR — it never
  // writes a static index.html, which breaks Capacitor's offline webDir
  // (".output/public", see capacitor.config.json). "node-server" produces a
  // real standalone server we can boot briefly to render one; see
  // scripts/generate-static-shell.mjs (runs automatically via the "postbuild"
  // npm script). The same ".output/public" folder this produces is also what
  // gets deployed to Netlify (see netlify.toml) — the app is client/IndexedDB
  // -driven after the initial shell loads, so a static host works for both.
  nitro: { preset: "node-server" },
});
