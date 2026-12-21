import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

if (process.platform !== "darwin") {
  console.error("Run npm run pack on macOS.");
  process.exit(1);
}

const appName = "SESHAT-1221.app";
const dist = "dist";
const destination = join(dist, appName);
const cargoBin = join(process.env.CARGO_HOME || join(homedir(), ".cargo"), "bin");
const env = { ...process.env, PATH: [process.env.PATH, cargoBin].filter(Boolean).join(delimiter) };

execFileSync("npm", ["run", "desktop", "--", "--bundles", "app"], {
  env,
  stdio: "inherit",
});

mkdirSync(dist, { recursive: true });
const staging = mkdtempSync(join(dist, ".pack-"));
const app = join(staging, appName);
const previous = join(staging, "previous.app");
let keepStaging = false;

try {
  execFileSync("ditto", [join("src-tauri/target/release/bundle/macos", appName), app]);
  try {
    execFileSync("codesign", ["--verify", "--deep", "--strict", app], { stdio: "pipe" });
  } catch {
    execFileSync("codesign", ["--force", "--sign", "-", app], { stdio: "inherit" });
    execFileSync("codesign", ["--verify", "--deep", "--strict", app]);
  }

  const library = join(staging, "Test Library");
  const child = spawn(join(app, "Contents/MacOS/seshat-1221"), ["--library", library], {
    stdio: "inherit",
  });
  await once(child, "spawn");
  try {
    const deadline = Date.now() + 15_000;
    while (!existsSync(join(library, "media"))) {
      if (child.exitCode !== null || child.signalCode !== null || Date.now() >= deadline) {
        throw new Error("The app did not start with a disposable library.");
      }
      await delay(100);
    }
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, "exit");
      child.kill();
      const forceStop = setTimeout(() => child.kill("SIGKILL"), 5_000);
      try {
        await exited;
      } finally {
        clearTimeout(forceStop);
      }
    }
  }

  if (existsSync(destination)) renameSync(destination, previous);
  try {
    renameSync(app, destination);
  } catch (error) {
    if (existsSync(previous)) {
      keepStaging = true;
      console.error("Previous app saved at", previous);
      renameSync(previous, destination);
      keepStaging = false;
    }
    throw error;
  }
  console.log("Updated", destination);
} finally {
  if (!keepStaging) rmSync(staging, { recursive: true, force: true });
}
