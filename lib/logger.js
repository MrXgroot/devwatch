"use strict";

const fs = require("fs");
const path = require("path");
const chalk = require("chalk");

const LEVELS = { silent: 0, error: 1, warn: 2, info: 3, debug: 4 };

class Logger {
  constructor(cfg = {}) {
    this._level = LEVELS[cfg.level ?? "info"] ?? 3;
    this._ts = cfg.timestamps ?? true;
    this._colors = cfg.colors ?? true;
    this._prefix = cfg.prefix ?? "devwatch";
    this._stream = cfg.file
      ? fs.createWriteStream(path.resolve(process.cwd(), cfg.file), {
          flags: "a",
        })
      : null;
  }

  error(msg) {
    this._write(1, "error", msg, chalk.red.bold("ERR"));
  }
  warn(msg) {
    this._write(2, "warn", msg, chalk.yellow("WRN"));
  }
  info(msg) {
    this._write(3, "info", msg, chalk.cyan("INF"));
  }
  debug(msg) {
    this._write(4, "debug", msg, chalk.gray("DBG"));
  }

  _write(lvl, name, msg, badge) {
    if (lvl > this._level) return;

    const ts = this._ts
      ? chalk.gray(new Date().toTimeString().slice(0, 8)) + " "
      : "";
    const prefix = chalk.dim(`[${this._prefix}]`);
    const line = this._colors
      ? `${ts}${prefix} ${badge} ${msg}`
      : `${this._ts ? new Date().toTimeString().slice(0, 8) + " " : ""}[${this._prefix}] ${name.toUpperCase()} ${msg}`;

    (lvl === 1 ? process.stderr : process.stdout).write(line + "\n");

    if (this._stream) {
      this._stream.write(
        `${new Date().toISOString()} [${this._prefix}] ${name.toUpperCase()} ${msg}\n`,
      );
    }
  }

  close() {
    this._stream?.end();
  }
}

module.exports = { Logger };
