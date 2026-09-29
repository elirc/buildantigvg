import { createRequire } from "node:module";
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { createServer } from "node:net";
import {
  openSync,
  closeSync,
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, relative, isAbsolute, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const execute = promisify(execFile);
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const mode = process.argv[2] || "backend";
if (!["backend", "verify", "browser", "database-check"].includes(mode))
  throw new Error("Use backend, verify, browser, or database-check.");
const binaryDirectory =
  process.env.POSTGRES_BIN ||
  (process.platform === "win32"
    ? "C:\\Program Files\\PostgreSQL\\18\\bin"
    : "");
const binary = (name) =>
  binaryDirectory
    ? join(binaryDirectory, name + (process.platform === "win32" ? ".exe" : ""))
    : name;
const results = resolve(
  process.env.WORKFORCE_VERIFY_RESULTS_DIR || join(root, ".verification"),
);
mkdirSync(results, { recursive: true });
const temporary = mkdtempSync(join(tmpdir(), "astra-workforce-pg-"));
const cluster = join(temporary, "cluster");
const ports = new Set();
async function freePort() {
  let port;
  do {
    port = await new Promise((resolvePort, reject) => {
      const probe = createServer();
      probe.once("error", reject);
      probe.listen(0, "127.0.0.1", () => {
        const selected = probe.address().port;
        probe.close(() => resolvePort(selected));
      });
    });
  } while (ports.has(port));
  ports.add(port);
  return port;
}
const port = await freePort();
const env = {
  ...process.env,
  DATABASE_URL: `postgresql://astra_test@127.0.0.1:${port}/astra_workforce_test?schema=public`,
  WORKFORCE_TEST_DATABASE: "owned-temporary-cluster",
  CI: "1",
  NODE_ENV: "test",
  JWT_SECRET: "synthetic-test-only-secret-at-least-32-characters",
  DEMO_PASSWORD: "Synthetic-Test-Password-2026",
};
let startAttempted = false;
let safeToRemove = true;
// pg_ctl can exit while postgres retains inherited pipe handles on Windows.
// Redirect to a file and await the controller process exit, not pipe closure.
async function controlPostgres(label, executable, args, cwd, timeout) {
  const log = join(results, `${label}.log`);
  const fd = openSync(log, 'w');
  try {
    await new Promise((resolveRun, reject) => {
      const child = spawn(executable, args, { cwd, env, windowsHide: true, stdio: ['ignore', fd, fd] });
      const timer = setTimeout(() => { child.kill(); reject(new Error('PostgreSQL controller timed out.')); }, timeout);
      child.once('error', error => { clearTimeout(timer); reject(error); });
      child.once('exit', code => { clearTimeout(timer); code === 0 ? resolveRun() : reject(new Error(`PostgreSQL controller exited ${code}.`)); });
    });
    return { stdout: readFileSync(log, 'utf8'), stderr: '' };
  } catch(error) { error.stdout = readFileSync(log, 'utf8'); throw error; }
  finally { closeSync(fd); }
}
async function run(label, executable, args, cwd = root, timeout = 180_000) {
  console.log(`START ${label}`);
  try {
    const result = label.startsWith("postgres-") ? await controlPostgres(label, executable, args, cwd, timeout) : await execute(executable, args, {
      cwd,
      env,
      windowsHide: true,
      timeout,
      maxBuffer: 16 * 1024 * 1024,
    });
    writeFileSync(join(results, `${label}.log`), result.stdout + result.stderr);
    console.log(`PASS ${label}`);
    return result;
  } catch (error) {
    writeFileSync(
      join(results, `${label}.log`),
      String(error.stdout || "") +
        String(error.stderr || "") +
        "\n" +
        error.message,
    );
    throw new Error(`${label} failed. See ${join(results, `${label}.log`)}`, {
      cause: error,
    });
  }
}
const node = (label, relativeCli, args, cwd = root, timeout) => {
  const parts = relativeCli.split("node_modules/").pop().split("/");
  const pkg = parts[0].startsWith("@")
    ? parts.splice(0, 2).join("/")
    : parts.shift();
  const entry = join(
    dirname(
      createRequire(join(cwd, "package.json")).resolve(pkg + "/package.json"),
    ),
    ...parts,
  );
  return run(label, process.execPath, [entry, ...args], cwd, timeout);
};
try {
  await run("initdb", binary("initdb"), [
    "-D",
    cluster,
    "--username=astra_test",
    "--auth=trust",
    "--encoding=UTF8",
    "--no-locale",
  ]);
  startAttempted = true;
  safeToRemove = false;
  await run("postgres-start", binary("pg_ctl"), [
    "-D",
    cluster,
    "-l",
    join(results, "postgres.log"),
    "-o",
    `-h 127.0.0.1 -p ${port}`,
    "-w",
    "start",
  ]);
  await run("createdb", binary("createdb"), [
    "-h",
    "127.0.0.1",
    "-p",
    String(port),
    "-U",
    "astra_test",
    "astra_workforce_test",
  ]);
  await node(
    "prisma-generate",
    "node_modules/prisma/build/index.js",
    ["generate"],
    join(root, "apps/api"),
  );
  await node(
    "migrations",
    "node_modules/prisma/build/index.js",
    ["migrate", "deploy"],
    join(root, "apps/api"),
  );
  if (mode !== "database-check") {
    let backend;
    if (mode !== "browser") {
    await node(
      "backend-tests",
      "node_modules/jest/bin/jest.js",
      ["--runInBand", "--json", "--outputFile", join(results, "backend.json")],
      join(root, "apps/api"),
    );
    backend = JSON.parse(
      readFileSync(join(results, "backend.json"), "utf8"),
    );
    if (
      !backend.success ||
      !backend.numTotalTests ||
      backend.numFailedTests ||
      backend.numPendingTests
    )
      throw new Error("Backend tests did not all pass.");
    }
    const summary = {
      passed: true,
      ...(backend ? { backendTests: backend.numPassedTests } : {}),
      database:
        "PostgreSQL; fresh helper-owned loopback cluster; migrations applied",
      mode,
    };
    if (["verify", "browser"].includes(mode)) {
      await node(
        "backend-build",
        "apps/api/node_modules/typescript/bin/tsc",
        ["-p", "tsconfig.build.json"],
        join(root, "apps/api"),
      );
      await node(
        "frontend-build",
        "node_modules/vite/bin/vite.js",
        ["build"],
        join(root, "apps/web"),
      );
      await node(
        "frontend-typecheck",
        "node_modules/typescript/bin/tsc",
        ["-b"],
        join(root, "apps/web"),
      );
      await node(
        "frontend-lint",
        "node_modules/eslint/bin/eslint.js",
        ["."],
        join(root, "apps/web"),
      );
      await node(
        "seed",
        "node_modules/ts-node/dist/bin.js",
        ["prisma/seed.ts"],
        join(root, "apps/api"),
      );
      await node(
        "seed-repeat",
        "node_modules/ts-node/dist/bin.js",
        ["prisma/seed.ts"],
        join(root, "apps/api"),
      );
      env.WORKFORCE_API_PORT = String(await freePort());
      env.WORKFORCE_WEB_PORT = String(await freePort());
      const browser = await node(
        "browser-tests",
        "node_modules/playwright/cli.js",
        ["test", "--reporter=json"],
        root,
        300_000,
      );
      writeFileSync(join(results, "browser.json"), browser.stdout);
      const stats = JSON.parse(browser.stdout).stats;
      if (!stats.expected || stats.unexpected || stats.flaky || stats.skipped)
        throw new Error("Browser tests did not all pass.");
      Object.assign(summary, {
        browserTests: stats.expected,
        backendBuild: true,
        frontendBuild: true,
      });
    }
    writeFileSync(
      join(results, "results.json"),
      JSON.stringify(summary, null, 2),
    );
    console.log(JSON.stringify(summary));
  }
} finally {
  if (startAttempted) {
    try {
      await run("postgres-stop", binary("pg_ctl"), [
        "-D",
        cluster,
        "-m",
        "fast",
        "-w",
        "stop",
      ]);
      safeToRemove = true;
    } catch (error) {
      safeToRemove = false;
      console.error(
        `Shutdown was not confirmed; retained cluster directory: ${cluster}`,
      );
      throw error;
    }
  }
  const inside = relative(resolve(tmpdir()), resolve(temporary));
  if (
    safeToRemove &&
    inside &&
    !inside.startsWith("..") &&
    !isAbsolute(inside) &&
    inside.startsWith("astra-workforce-pg-")
  )
    rmSync(temporary, { recursive: true, force: true });
}
