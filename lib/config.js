"use strict";

const path = require("path");
const fs = require("fs");

const DEFAULTS = {
  entry: null,

  // Runtime: "node" | "bun" | "ts-node" | "esm"
  runtime: "node",
  runtimeArgs: [], // flags before your file  e.g. ["--inspect"]
  scriptArgs: [], // flags after  your file  e.g. ["--port","3000"]

  env: "default",
  envFiles: {
    default: ".env",
    dev: ".env.development",
    prod: ".env.production",
    test: ".env.test",
  },

  watch: {
    paths: [], // extra dirs/files to watch beyond entry
    ignore: ["node_modules", ".git", "dist", "build", "coverage", "*.log"],
    extensions: [".js", ".mjs", ".cjs", ".json", ".ts", ".jsx", ".tsx"],
    depth: 10,
  },

  runner: {
    debounce: 250, // ms to wait after last change
    clearConsole: true, // wipe terminal on restart
    gracefulShutdown: true, // SIGTERM → wait → SIGKILL
    killTimeout: 3000, // ms before force-kill
    restartOnError: false, // auto-restart on non-zero exit
    maxRestarts: 0, // 0 = unlimited (crash-loop guard)
    restartWindowMs: 10000,
  },

  hooks: {
    beforeStart: null, // shell string or async fn(ctx)
    beforeRestart: null,
    afterRestart: null,
    onCrash: null,
  },

  notify: {
    enabled: false, // desktop notifications (needs node-notifier)
    onStart: false,
    onRestart: true,
    onCrash: true,
  },

  log: {
    level: "info", // silent | error | warn | info | debug
    timestamps: true,
    colors: true,
    prefix: "devwatch",
    file: null, // write logs to this path too
  },
};

function deepMerge(base, over) {
  const out = { ...base };
  for (const k of Object.keys(over ?? {})) {
    if (
      over[k] !== null &&
      typeof over[k] === "object" &&
      !Array.isArray(over[k]) &&
      typeof base[k] === "object" &&
      !Array.isArray(base[k])
    ) {
      out[k] = deepMerge(base[k], over[k]);
    } else {
      out[k] = over[k];
    }
  }
  return out;
}

async function loadConfig(configArg) {
  let user = {};

  const candidates = configArg
    ? [path.resolve(process.cwd(), configArg)]
    : [
        path.join(process.cwd(), "devwatch.config.js"),
        path.join(process.cwd(), "devwatch.config.cjs"),
        path.join(process.cwd(), "devwatch.config.json"),
      ];

  for (const p of candidates) {
    if (!fs.existsSync(p)) continue;
    user = p.endsWith(".json")
      ? JSON.parse(fs.readFileSync(p, "utf8"))
      : require(p);
    if (typeof user === "function") user = await user();
    break;
  }

  // Fallback: package.json "devwatch" field
  if (!Object.keys(user).length) {
    const pkgPath = path.join(process.cwd(), "package.json");
    if (fs.existsSync(pkgPath)) {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
      if (pkg.devwatch) user = pkg.devwatch;
    }
  }

  return deepMerge(DEFAULTS, user);
}

module.exports = { loadConfig, DEFAULTS };
