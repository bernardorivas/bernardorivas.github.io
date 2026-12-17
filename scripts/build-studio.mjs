import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import assert from "node:assert/strict";

const origin = process.env.NEXT_PUBLIC_DSGRN_API_ORIGIN || "";
const read = (file) => readFileSync("out/" + file, "utf8");
const options = { cwd: "studio", stdio: "inherit", env: { ...process.env, VITE_API_ORIGIN: origin } };
const examples = ["mixed-2.b64", "repressilator.b64", "emt-6d.b64"];
const zip = "DSGRN-Studio.zip";
assert.ok(read("software/index.html").includes('href="/dsgrn/"'));
assert.ok(read("sitemap.xml").includes("bernardorivas.com/dsgrn/"));
if (process.env.GITHUB_ACTIONS) assert.equal(origin, "", "GitHub Pages must build without a compute server.");

execFileSync("npm", ["test"], options);
execFileSync("npm", ["run", "build", "--", ...(origin ? [] : ["--mode", "pages"]),
  "--outDir=../out/dsgrn", "--emptyOutDir"], options);
if (!origin) {
  // Keep the standalone assets separate. Local research and offline reports use root URLs.
  execFileSync("npm", ["exec", "--", "vite", "build", "--outDir=.studio/local-dist", "--emptyOutDir"], options);
  execFileSync("python3", ["package_local.py", ".studio/local-dist", "../out/dsgrn/" + zip], options);
  mkdirSync("out/dsgrn/examples");
  for (const name of examples) copyFileSync("studio/examples/" + name, "out/dsgrn/examples/" + name);
  execFileSync("node", ["tests/pages_smoke.mjs", "../out/dsgrn"], options);
}

const index = read("dsgrn/index.html");
assert.match(index, /src="\/dsgrn\/assets\/[^"]+\.js"/);
assert.match(index, /href="\/dsgrn\/assets\/[^"]+\.css"/);
assert.ok(index.includes('href="/dsgrn/favicon.svg"'));
assert.ok(index.replaceAll("&#39;", "'").includes('connect-src ' + (origin || "'self'") + '"'));
const assets = readdirSync("out/dsgrn/assets");
if (origin) assert.ok(assets.some(file => file.endsWith(".js") && read("dsgrn/assets/" + file).includes(origin)));
const allowed = ["LICENSE", "licenses.md", "index.html", "favicon.svg", "assets"];
if (!origin) allowed.push(zip, "examples", ...examples.map(name => "examples/" + name));
for (const path of readdirSync("out/dsgrn", { recursive: true })) {
  assert.ok(allowed.includes(path) || /^assets\/[\w.-]+\.(js|css|woff2)$/.test(path), "Unexpected Studio export " + path);
  if (path.endsWith(".css")) {
    for (const [, url] of read("dsgrn/" + path).matchAll(/url\(["']?([^()"']+\.woff2)/g)) {
      assert.ok(url.startsWith("/dsgrn/assets/") && assets.includes(url.slice("/dsgrn/assets/".length)), url);
    }
  }
}
