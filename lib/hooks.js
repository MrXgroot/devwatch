"use strict";

const { execSync } = require("child_process");

/**
 * Run a hook. Hook may be:
 *   - a shell command string  →  run via execSync (inherits stdio)
 *   - an async/sync function  →  called with ctx object
 */
async function runHook(hook, ctx, logger) {
  if (!hook) return;
  try {
    if (typeof hook === "function") {
      await hook(ctx);
    } else if (typeof hook === "string") {
      logger.debug(`Hook: ${hook}`);
      execSync(hook, { stdio: "inherit", cwd: process.cwd() });
    }
  } catch (err) {
    logger.warn(`Hook failed: ${err.message}`);
  }
}

module.exports = { runHook };
