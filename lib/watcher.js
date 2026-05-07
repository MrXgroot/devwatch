"use strict";

const path = require("path");
const { spawn } = require("child_process");
const chokidar = require("chokidar");
const { loadEnv } = require("./env");
const { runHook } = require("./hooks");

const RUNTIMES = {
  node: process.execPath,
  bun: "bun",
  "ts-node": "ts-node",
  esm: process.execPath,
};

const RUNTIME_PREPEND = {
  esm: ["--experimental-vm-modules"],
};

class Watcher {
  constructor({ file, config, logger }) {
    this.file = file;
    this.config = config;
    this.logger = logger;
    this._proc = null;
    this._timer = null;
    this._watcher = null;
    this._restartCount = 0;
    this._windowStart = Date.now();
    this._firstRun = true;
    this._stopping = false;
    this._startedAt = null;
  }

  // ── Public ────────────────────────────────────────────────────────────────

  async start() {
    this._printBanner();
    this._registerSignals();

    if (this.config.hooks.beforeStart) {
      await runHook(this.config.hooks.beforeStart, this._ctx(), this.logger);
    }

    this._attachWatcher();
    await this._spawn();
  }

  async stop() {
    this._stopping = true;
    if (this._timer) clearTimeout(this._timer);
    if (this._watcher) await this._watcher.close();
    await this._kill();
    this.logger.info("Stopped.");
  }

  // ── Internals ─────────────────────────────────────────────────────────────

  _printBanner() {
    const { runtime, env } = this.config;
    const rel = path.relative(process.cwd(), this.file);
    this.logger.info(
      `Starting  \x1b[36m${rel}\x1b[0m  [runtime: ${runtime}]  [env: ${env}]`,
    );
    this.logger.info(`Press \x1b[33mCtrl+C\x1b[0m to stop\n`);
  }

  _attachWatcher() {
    const { watch } = this.config;
    const watchList = [this.file, ...watch.paths];

    this._watcher = chokidar.watch(watchList, {
      ignored: watch.ignore,
      persistent: true,
      depth: watch.depth,
      ignoreInitial: true,
    });

    this._watcher.on("change", (p) => this._schedule(p));
    this._watcher.on("add", (p) => this._schedule(p));
    this._watcher.on("unlink", (p) => this._schedule(p));
    this._watcher.on("error", (e) =>
      this.logger.warn(`Watcher error: ${e.message}`),
    );
  }

  _schedule(changedFile) {
    if (this._stopping) return;
    const ext = require("path").extname(changedFile);
    if (
      this.config.watch.extensions.length &&
      !this.config.watch.extensions.includes(ext)
    )
      return;

    clearTimeout(this._timer);
    this._timer = setTimeout(
      () => this._restart(changedFile),
      this.config.runner.debounce,
    );
  }

  async _restart(changedFile) {
    if (this._stopping) return;

    if (!this._withinRestartLimit()) {
      this.logger.error(
        `Crash-loop guard: ${this.config.runner.maxRestarts} restarts in ` +
          `${this.config.runner.restartWindowMs}ms — stopping.`,
      );
      process.exit(1);
    }

    const rel = path.relative(process.cwd(), changedFile);
    this.logger.info(`\x1b[33m↻\x1b[0m  ${rel} changed — restarting…`);

    if (this.config.hooks.beforeRestart) {
      await runHook(
        this.config.hooks.beforeRestart,
        this._ctx({ changedFile }),
        this.logger,
      );
    }

    await this._kill();
    await this._spawn();

    if (this.config.hooks.afterRestart) {
      await runHook(
        this.config.hooks.afterRestart,
        this._ctx({ changedFile }),
        this.logger,
      );
    }

    this._notify("restart");
  }

  async _spawn() {
    if (this.config.runner.clearConsole && !this._firstRun) {
      process.stdout.write("\x1Bc");
    }
    this._firstRun = false;

    const runtime = RUNTIMES[this.config.runtime] || this.config.runtime;
    const preArgs = RUNTIME_PREPEND[this.config.runtime] || [];
    const spawnArgs = [
      ...preArgs,
      ...this.config.runtimeArgs,
      this.file,
      ...this.config.scriptArgs,
    ];
    const env = this._buildEnv();

    this.logger.debug(`$ ${runtime} ${spawnArgs.join(" ")}`);
    this._startedAt = Date.now();

    const child = spawn(runtime, spawnArgs, {
      stdio: "inherit",
      env,
      cwd: process.cwd(),
    });
    this._proc = child;

    child.on("error", (err) => {
      if (err.code === "ENOENT")
        this.logger.error(`Runtime not found: "${runtime}" — is it installed?`);
      else this.logger.error(`Spawn error: ${err.message}`);
    });

    child.on("exit", (code, signal) => {
      if (this._stopping) return;
      const uptime = ((Date.now() - this._startedAt) / 1000).toFixed(1);
      if (signal) this.logger.debug(`Killed by ${signal} (${uptime}s)`);
      else if (!code)
        this.logger.info(
          `\x1b[32m✓\x1b[0m  Exited cleanly (${uptime}s) — watching…`,
        );
      else this._onCrash(code, uptime);
    });
  }

  async _onCrash(code, uptime) {
    this.logger.warn(`\x1b[31m✖\x1b[0m  Exited with code ${code} (${uptime}s)`);
    if (this.config.hooks.onCrash) {
      await runHook(
        this.config.hooks.onCrash,
        this._ctx({ exitCode: code }),
        this.logger,
      );
    }
    this._notify("crash");
    if (this.config.runner.restartOnError) {
      this.logger.info("restartOnError: restarting…");
      await this._spawn();
    } else {
      this.logger.info("Watching for changes…");
    }
  }

  _withinRestartLimit() {
    const { maxRestarts, restartWindowMs } = this.config.runner;
    if (!maxRestarts) return true;
    const now = Date.now();
    if (now - this._windowStart > restartWindowMs) {
      this._windowStart = now;
      this._restartCount = 0;
    }
    return ++this._restartCount <= maxRestarts;
  }

  _kill() {
    const child = this._proc;
    if (!child || child.exitCode !== null) return Promise.resolve();
    this._proc = null;

    return new Promise((resolve) => {
      const { gracefulShutdown, killTimeout } = this.config.runner;
      child.once("exit", resolve);
      if (gracefulShutdown) {
        child.kill("SIGTERM");
        const t = setTimeout(() => child.kill("SIGKILL"), killTimeout);
        child.once("exit", () => clearTimeout(t));
      } else {
        child.kill("SIGKILL");
      }
    });
  }

  _buildEnv() {
    const envName = this.config.env;
    const envFile =
      this.config.envFiles?.[envName] ?? this.config.envFiles?.default;
    if (envFile) {
      const loaded = loadEnv(require("path").resolve(process.cwd(), envFile));
      if (loaded) this.logger.debug(`Loaded ${envFile}`);
    }
    return { ...process.env, DEVWATCH_ENV: envName };
  }

  _ctx(extra = {}) {
    return {
      file: this.file,
      env: this.config.env,
      config: this.config,
      ...extra,
    };
  }

  _notify(event) {
    const { notify } = this.config;
    if (!notify.enabled) return;
    if (event === "restart" && !notify.onRestart) return;
    if (event === "crash" && !notify.onCrash) return;
    try {
      require("node-notifier").notify({
        title: "devwatch",
        message:
          event === "restart"
            ? `Restarted: ${path.basename(this.file)}`
            : `Crashed: ${path.basename(this.file)}`,
        sound: event === "crash",
      });
    } catch {
      /* optional dep — silently skip */
    }
  }

  _registerSignals() {
    const bye = async (sig) => {
      this.logger.info(`\n${sig} received — shutting down…`);
      await this.stop();
      process.exit(0);
    };
    process.once("SIGINT", () => bye("SIGINT"));
    process.once("SIGTERM", () => bye("SIGTERM"));
  }
}

module.exports = { Watcher };
