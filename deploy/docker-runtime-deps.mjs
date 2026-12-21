// Used by the Dockerfile. The API server is bundled into dist/*.mjs, but some packages are left out of
// the bundle on purpose (build.mjs "external": @azure/*, @google-cloud/*, sharp, officeparser, ...).
// Those must be installed next to dist/ in the runtime image, or the server stops at start with
// ERR_MODULE_NOT_FOUND. This script finds every package the bundle still imports and writes a
// package.json that pins each one to the exact version installed in the workspace.
//
// Usage: node deploy/docker-runtime-deps.mjs <api-server dir> <output dir> [extra package ...]
// Extra packages: ones the server loads in a way the bundle does not show, e.g. a child process
// (ETO text search runs `node -e "import Tesseract from 'tesseract.js'"`).
import { readFileSync, readdirSync, writeFileSync, mkdirSync, realpathSync } from "node:fs";
import { builtinModules, createRequire } from "node:module";
import path from "node:path";

const [serverArg, outArg, ...extraPackages] = process.argv.slice(2);
const [serverDir, outDir] = [serverArg, outArg].map((p) => p && path.resolve(p));
if (!serverDir || !outDir) throw new Error("Usage: node deploy/docker-runtime-deps.mjs <api-server dir> <output dir>");

const builtins = new Set(builtinModules.flatMap((m) => [m, `node:${m}`]));
const distDir = path.join(serverDir, "dist");
const found = new Set();
// esbuild writes external imports as their own statements: `import { x } from "pkg";`, `import("pkg")`, `__require("pkg")`.
const patterns = [
  /^\s*import\s[^;]*?\bfrom\s*["']([^"'./][^"']*)["']/gm,
  /^\s*import\s*["']([^"'./][^"']*)["']/gm,
  /\bimport\(\s*["']([^"'./][^"']*)["']\s*\)/g,
  /\b__require\(\s*["']([^"'./][^"']*)["']\s*\)/g,
];
const VALID = /^(@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*(\/.*)?$/;

function walk(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.(m?js|cjs)$/.test(e.name)) {
      const src = readFileSync(p, "utf8");
      for (const re of patterns) for (const m of src.matchAll(re)) if (VALID.test(m[1])) found.add(m[1]);
    }
  }
}
walk(distDir);
for (const name of extraPackages) found.add(name);

const pkgName = (spec) => (spec.startsWith("@") ? spec.split("/").slice(0, 2).join("/") : spec.split("/")[0]);
const requireFromServer = createRequire(path.join(serverDir, "package.json"));
const deps = {};
const skipped = [];
for (const spec of found) {
  if (builtins.has(spec) || builtins.has(spec.split("/")[0])) continue;
  const name = pkgName(spec);
  if (deps[name]) continue;
  let version;
  try {
    // Find the package's own package.json by walking up from its resolved entry.
    let dir = path.dirname(realpathSync(requireFromServer.resolve(name)));
    for (;;) {
      try {
        const pj = JSON.parse(readFileSync(path.join(dir, "package.json"), "utf8"));
        if (pj.name === name) { version = pj.version; break; }
      } catch { /* keep walking */ }
      const up = path.dirname(dir);
      if (up === dir) break;
      dir = up;
    }
  } catch { /* not resolvable from the server: an optional import the bundle guards */ }
  if (version) deps[name] = version;
  else skipped.push(name);
}

mkdirSync(outDir, { recursive: true });
writeFileSync(
  path.join(outDir, "package.json"),
  JSON.stringify({ name: "api-server-runtime", private: true, type: "module", dependencies: deps }, null, 2) + "\n",
);
console.log("Runtime packages for the image:", deps);
if (skipped.length) console.log("Not installed in the workspace (left out, guarded optional imports):", skipped);
