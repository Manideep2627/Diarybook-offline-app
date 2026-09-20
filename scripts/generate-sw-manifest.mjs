// Runs after `vite build` (and after generate-static-shell.mjs — both are
// chained from the "postbuild" npm script, which npm runs automatically
// right after "build"; see package.json).
//
// Vite fingerprints JS/CSS with a content hash per deploy, so public/sw.js
// can't know their filenames in advance without this. Rather than relying
// on the service worker's runtime cache-as-you-fetch behavior to
// eventually pick up every generated file — which only guarantees
// coverage of whatever the browser happened to request during that one
// visit — this script lists literally every file that actually exists in
// the production output on disk, so the service worker's install step can
// precache all of them deterministically in one go. This is what makes
// "load the app once online" sufficient, with no dependency on how many
// chunks Vite happened to split the build into, or whether every route
// component is reachable from the initial page load.
import { readdir, writeFile, stat } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join, relative, sep } from "node:path";

const rootDir = dirname(dirname(fileURLToPath(import.meta.url)));
const publicDir = join(rootDir, ".output/public");
const outFile = join(publicDir, "sw-precache-manifest.json");

// Not application resources the service worker should fetch-and-cache:
// the manifest file names itself (avoid a self-referential entry), the
// service worker's own script (the browser manages that file's caching
// separately — see the Cache-Control: no-cache rule in netlify.toml), and
// Netlify's own deploy-time config files (never meant to be requested by
// the browser as a page resource).
const EXCLUDE = new Set(["sw-precache-manifest.json", "sw.js", "_headers", "_redirects"]);

async function walk(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await walk(full)));
    } else if (entry.isFile()) {
      files.push(full);
    }
  }
  return files;
}

async function main() {
  const info = await stat(publicDir).catch(() => null);
  if (!info || !info.isDirectory()) {
    throw new Error(`${publicDir} does not exist — run "vite build" first.`);
  }

  const allFiles = await walk(publicDir);
  const urls = allFiles
    .map((f) => "/" + relative(publicDir, f).split(sep).join("/"))
    .filter((url) => !url.endsWith(".map"))
    .filter((url) => !EXCLUDE.has(url.replace(/^\//, "")));

  if (!urls.includes("/index.html")) {
    // generate-static-shell.mjs runs first in the postbuild chain and is
    // what's actually responsible for writing this file — if it's not
    // here, that step failed silently and this manifest would tell the
    // service worker to precache an app with no shell at all.
    throw new Error(
      "No /index.html found in .output/public — generate-static-shell.mjs must run before this script.",
    );
  }

  await writeFile(outFile, JSON.stringify(urls), "utf8");
  console.log(`Wrote service-worker precache manifest with ${urls.length} files to ${outFile}`);
}

main().catch((err) => {
  console.error("Failed to generate service-worker precache manifest:", err);
  process.exit(1);
});
