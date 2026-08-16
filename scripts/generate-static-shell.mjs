// Runs after `vite build`. TanStack Start (via nitro) only emits
// server-rendered routes into .output/server — it does NOT write a static
// .output/public/index.html. Capacitor's webDir (".output/public") needs a
// real index.html on disk, since the native shell has no server to talk to
// once offline.
//
// This script boots the just-built server for a moment, requests "/" (which
// is the app's client-only shell route — see src/routes/index.tsx, ssr:
// false), saves that response as .output/public/index.html, then shuts the
// server down. The result is the same document TanStack Start would normally
// serve on first load, just captured to disk instead of rendered per-request.
import { spawn } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const rootDir = dirname(dirname(fileURLToPath(import.meta.url)));
const serverEntry = join(rootDir, ".output/server/index.mjs");
const outFile = join(rootDir, ".output/public/index.html");

function waitForListeningUrl(child) {
  return new Promise((resolve, reject) => {
    let output = "";
    const onData = (chunk) => {
      output += chunk.toString();
      const match = output.match(/Listening on:\s*(http:\/\/\S+)/i);
      if (match) {
        child.stdout.off("data", onData);
        resolve(match[1].replace(/\/$/, ""));
      }
    };
    child.stdout.on("data", onData);
    child.stderr.on("data", (chunk) => process.stderr.write(chunk));
    child.once("error", reject);
    child.once("exit", (code) => {
      if (code !== 0) reject(new Error(`Server process exited with code ${code} before it started listening`));
    });
    setTimeout(() => reject(new Error("Timed out waiting for server to start")), 20000);
  });
}

async function main() {
  const child = spawn(process.execPath, [serverEntry], {
    env: {
      ...process.env,
      PORT: "0",
      HOST: "127.0.0.1",
      // src/integrations/supabase/auth-middleware.ts reads the unprefixed
      // names at request time. CI only sets the VITE_-prefixed client
      // secrets, so fall back to those — same publishable/anon key either
      // way, safe to reuse. Without this, the shell render throws and this
      // script would silently capture that error page as index.html.
      SUPABASE_URL: process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL,
      SUPABASE_PUBLISHABLE_KEY:
        process.env.SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_PUBLISHABLE_KEY,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  try {
    const baseUrl = await waitForListeningUrl(child);
    const res = await fetch(`${baseUrl}/`);
    if (!res.ok) {
      throw new Error(`Shell request to / failed: ${res.status} ${res.statusText}`);
    }
    const html = await res.text();
    if (html.includes("Something went wrong") || html.includes("Missing Supabase environment variable")) {
      throw new Error(
        "The rendered shell looks like an SSR error page, not the real app. Refusing to write it as index.html. " +
          "Check that SUPABASE_URL / SUPABASE_PUBLISHABLE_KEY (or their VITE_ equivalents) are set.",
      );
    }
    if (!html.includes("<!DOCTYPE html>") || !html.includes("<script")) {
      console.warn("Warning: generated shell HTML looks unexpectedly small or malformed — check the output.");
    }
    await writeFile(outFile, html, "utf8");
    console.log(`Wrote static shell to ${outFile} (${html.length} bytes)`);
  } finally {
    child.kill();
  }
}

main().catch((err) => {
  console.error("Failed to generate static shell:", err);
  process.exit(1);
});
