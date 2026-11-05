import {
  cp,
  mkdir,
  readFile,
  readdir,
  stat,
  writeFile,
} from "node:fs/promises";
import { resolve, join } from "node:path";
import { createHash } from "node:crypto";

// Overlay only experiment entries/assets onto a verified copy of the current site.
// Never rebuild or replace the live root/OAuth configuration as a side effect.
const [baselineArg, outputArg, versionArg] = process.argv.slice(2);
if (!baselineArg || !outputArg)
  throw new Error(
    "Usage: node scripts/package-experiences.mjs BASELINE_DIST NEW_OUTPUT [1..5]",
  );
const baseline = resolve(baselineArg);
const output = resolve(outputArg);
const build = resolve("dist");
if (
  [baseline, build].includes(output) ||
  output.startsWith(`${baseline}/`) ||
  output.startsWith(`${build}/`)
)
  throw new Error("Output must be separate from baseline and build");
const versions = versionArg ? [Number(versionArg)] : [1, 2, 3, 4, 5];
if (versions.some((n) => ![1, 2, 3, 4, 5].includes(n)))
  throw new Error("Version must be 1..5");
try {
  await stat(output);
  throw new Error("Output already exists; choose a fresh output directory");
} catch (e) {
  if (e.code !== "ENOENT") throw e;
}
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
await readFile(join(baseline, "index.html"));
await mkdir(output, { recursive: true });
await cp(baseline, output, { recursive: true });
for (const version of versions)
  await cp(join(build, `v${version}`), join(output, `v${version}`), {
    recursive: true,
  });
await mkdir(join(output, "assets"), { recursive: true });
for (const name of await readdir(join(build, "assets"))) {
  const incoming = await readFile(join(build, "assets", name));
  const destination = join(output, "assets", name);
  try {
    if (digest(await readFile(destination)) !== digest(incoming))
      throw new Error(`Asset collision: ${name}`);
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
    await writeFile(destination, incoming);
  }
}
// Dictionary paths are shared with the root app. Require byte-for-byte compatibility.
for (const name of await readdir(join(build, "japanese-dict"))) {
  if (
    digest(await readFile(join(build, "japanese-dict", name))) !==
    digest(await readFile(join(output, "japanese-dict", name)))
  )
    throw new Error(`Dictionary mismatch: ${name}`);
}
// Prove every pre-existing public file remains intact (including prior experiment assets).
let preserved = 0;
async function verify(relative = "") {
  for (const entry of await readdir(join(baseline, relative), {
    withFileTypes: true,
  })) {
    const name = join(relative, entry.name);
    if (entry.isDirectory()) await verify(name);
    else if (!versions.some((v) => name.startsWith(`v${v}/`))) {
      if (
        digest(await readFile(join(baseline, name))) !==
        digest(await readFile(join(output, name)))
      )
        throw new Error(`Baseline changed: ${name}`);
      preserved++;
    }
  }
}
await verify();
console.log(
  JSON.stringify({
    output,
    versions,
    preserved_files: preserved,
    root_preserved: true,
  }),
);
