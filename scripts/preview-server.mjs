// Local production preview server — serves the REAL .output/public build
// output as plain static files, exactly the way Netlify serves it in
// actual production (see netlify.toml: publish = ".output/public").
//
// Why this exists instead of `vite preview`: this project's Vite config
// sets nitro's preset to "node-server" and scripts/generate-static-shell.mjs
// pre-renders a real static index.html, specifically so production runs
// with NO live SSR server process — Netlify just serves static files.
// `vite preview` doesn't know that: @tanstack/start-plugin-core hooks the
// preview command to boot the SSR server bundle a typical TanStack Start
// app would have, and looks for it at dist/server/server.js — a file this
// project's build never produces, because this project doesn't run that
// server in production. That's a structural mismatch, not a bug to patch
// around inside vite preview itself.
//
// This server does nothing clever: it serves real files from .output/public
// with correct content types, falls back to index.html for any path that
// isn't a real file (matching Netlify's SPA fallback so client-side routes
// like /customers work when hit directly), and mirrors netlify.toml's
// no-cache rule for /sw.js so local testing of service-worker UPDATES
// behaves the same way it will in real production.
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join, normalize, sep } from "node:path";

const rootDir = dirname(dirname(fileURLToPath(import.meta.url)));
const publicDir = join(rootDir, ".output/public");
const PORT = Number(process.env.PORT) || 4173;
const HOST = "localhost";

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".ico": "image/x-icon",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
};

function contentTypeFor(filePath) {
  const ext = filePath.slice(filePath.lastIndexOf("."));
  return MIME_TYPES[ext] || "application/octet-stream";
}

async function resolveFile(urlPath) {
  // Strip query string / hash, decode, and prevent escaping publicDir via
  // "..". This is a local dev-only tool (not internet-exposed), but there's
  // no reason not to be careful.
  const cleanPath = decodeURIComponent(urlPath.split("?")[0].split("#")[0]);
  const safePath = normalize(cleanPath).replace(/^(\.\.[/\\])+/, "");
  const candidate = join(publicDir, safePath);
  if (!candidate.startsWith(publicDir + sep) && candidate !== publicDir) {
    return null;
  }
  try {
    const info = await stat(candidate);
    if (info.isFile()) return candidate;
    if (info.isDirectory()) {
      const indexCandidate = join(candidate, "index.html");
      const indexInfo = await stat(indexCandidate).catch(() => null);
      if (indexInfo?.isFile()) return indexCandidate;
    }
  } catch {
    // Not a real file — caller falls back to the SPA shell.
  }
  return null;
}

const server = createServer(async (req, res) => {
  try {
    const requestedPath = req.url === "/" ? "/index.html" : req.url;
    let filePath = await resolveFile(requestedPath);
    let status = 200;

    if (!filePath) {
      // No real file at this path — this is exactly the SPA-fallback case
      // (a client-side route like /customers, /billing, or the browser
      // requesting the DairyBook URL directly). Netlify would serve
      // index.html here too; this keeps local preview behavior identical.
      filePath = join(publicDir, "index.html");
      status = 200;
    }

    const body = await readFile(filePath);
    const headers = { "Content-Type": contentTypeFor(filePath) };

    // Mirrors netlify.toml's own rule: the service worker script itself
    // must never be long-cached, or the browser can keep running an old
    // worker after a new one's been deployed.
    if (filePath.endsWith(`${sep}sw.js`)) {
      headers["Cache-Control"] = "no-cache";
    }

    res.writeHead(status, headers);
    res.end(body);
  } catch (err) {
    res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
    res.end(`Preview server error: ${err instanceof Error ? err.message : String(err)}`);
  }
});

server.listen(PORT, HOST, () => {
  console.log(`  Local production preview: http://${HOST}:${PORT}/`);
  console.log(`  Serving:                  ${publicDir}`);
});
