"use strict";

const fs = require("fs");
const path = require("path");

/**
 * Load a .env file into process.env using dotenv.
 * Does NOT override already-set variables.
 * Returns true if the file was found and parsed.
 */
function loadEnv(filePath) {
  if (!fs.existsSync(filePath)) return false;
  require("dotenv").config({ path: filePath, override: false });
  return true;
}

module.exports = { loadEnv };
