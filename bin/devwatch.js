#!/usr/bin/env node
"use strict";

const path = require("path");
const fs = require("fs");
const argv = require("minimist")(process.argv.slice(2), {
  alias: {
    c: "config",
    e: "env",
    d: "delay",
    q: "quiet",
    h: "help",
    v: "version",
  },
  boolean: ["quiet", "help", "version", "init", "no-clear"],
  string: ["config", "env", "delay"],
});

const { loadConfig } = require("../lib/config");
const { Watcher } = require("../lib/watcher");
const { Logger } = require("../lib/logger");

if (argv.help) {
  console.log(`
  devwatch — smart file watcher & auto-runner

  Usage
    devwatch [file] [options]

  Options
    -c, --config <path>    Config file path  (default: devwatch.config.js)
    -e, --env    <name>    Environment name  (default | dev | prod | test)
    -d, --delay  <ms>      Debounce delay in ms  (overrides config)
    -q, --quiet            Suppress all output
        --no-clear         Don't clear console on restart
        --init             Scaffold a devwatch.config.js in current directory
    -v, --version          Print version
    -h, --help             Show this help

  Examples
    devwatch server.js
    devwatch src/index.js --delay 500 --env dev
    devwatch --config ./configs/watch.config.js
    devwatch --init
  `);
  process.exit(0);
}

if (argv.version) {
  console.log(`devwatch v${require("../package.json").version}`);
  process.exit(0);
}

if (argv.init) {
  const dest = path.join(process.cwd(), "devwatch.config.js");
  if (fs.existsSync(dest)) {
    console.log("devwatch.config.js already exists — nothing written.");
  } else {
    fs.copyFileSync(
      path.join(__dirname, "../templates/devwatch.config.template.js"),
      dest,
    );
    console.log(
      "✅  Created devwatch.config.js — edit it to suit your project.",
    );
  }
  process.exit(0);
}

(async () => {
  const config = await loadConfig(argv.config);

  if (argv.env) config.env = argv.env;
  if (argv.delay) config.runner.debounce = Number(argv.delay);
  if (argv.quiet) config.log.level = "silent";
  if (argv["no-clear"]) config.runner.clearConsole = false;

  const file = argv._[0] || config.entry;
  if (!file) {
    console.error(
      "\n  ✖  No file specified. Pass a file or set `entry` in devwatch.config.js\n",
    );
    process.exit(1);
  }

  const resolved = path.resolve(process.cwd(), file);
  if (!fs.existsSync(resolved)) {
    console.error(`\n  ✖  File not found: ${resolved}\n`);
    process.exit(1);
  }

  const logger = new Logger(config.log);
  const watcher = new Watcher({ file: resolved, config, logger });
  await watcher.start();
})();
