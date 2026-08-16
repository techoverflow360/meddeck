var childProcess = require("node:child_process");
var fs = require("node:fs");
var os = require("node:os");
var path = require("node:path");

var MINIMUM = { major: 20, minor: 19 };

function parsedVersion(value) {
  var parts = String(value || "").replace(/^v/, "").split(".");
  return {
    major: Number.parseInt(parts[0], 10) || 0,
    minor: Number.parseInt(parts[1], 10) || 0,
    patch: Number.parseInt(parts[2], 10) || 0,
  };
}

function isSupported(version) {
  return version.major > MINIMUM.major
    || (version.major === MINIMUM.major && version.minor >= MINIMUM.minor);
}

function compareVersions(left, right) {
  return (right.version.major - left.version.major)
    || (right.version.minor - left.version.minor)
    || (right.version.patch - left.version.patch);
}

function executableVersion(executable) {
  try {
    if (!executable || !fs.existsSync(executable)) return null;
    var probe = childProcess.spawnSync(executable, ["--version"], { encoding: "utf8" });
    if (probe.status !== 0) return null;
    return parsedVersion(probe.stdout);
  } catch (_error) {
    return null;
  }
}

function candidates() {
  var values = [
    process.execPath,
    process.env.MEDDECK_NODE,
    process.env.NVM_BIN && path.join(process.env.NVM_BIN, "node"),
    "/opt/homebrew/bin/node",
    "/usr/local/bin/node",
    "/usr/bin/node",
  ];
  var nvmRoots = [process.env.NVM_DIR, path.join(os.homedir(), ".nvm")].filter(Boolean);
  nvmRoots.forEach(function (root) {
    var versionsDirectory = path.join(root, "versions", "node");
    try {
      fs.readdirSync(versionsDirectory).forEach(function (name) {
        values.push(path.join(versionsDirectory, name, "bin", "node"));
      });
    } catch (_error) {
      // NVM is optional.
    }
  });
  return Array.from(new Set(values.filter(Boolean)));
}

var available = candidates()
  .map(function (executable) { return { executable: executable, version: executableVersion(executable) }; })
  .filter(function (item) { return item.version && isSupported(item.version); })
  .sort(compareVersions);
var selected = available[0];

if (!selected) {
  console.error("");
  console.error("MedDeck needs Node.js 20.19 or newer.");
  console.error("Install the current Node.js LTS release, reopen Terminal, and run this command again.");
  console.error("Download Node.js: https://nodejs.org/");
  console.error("");
  process.exit(1);
}

var argumentsToRun = process.argv.slice(2);
if (!argumentsToRun.length) {
  console.error("No MedDeck command was provided.");
  process.exit(1);
}

if (selected.executable !== process.execPath) {
  console.log(
    "Using installed Node.js v"
      + selected.version.major + "." + selected.version.minor + "." + selected.version.patch + ".",
  );
}

var result = childProcess.spawnSync(selected.executable, argumentsToRun, {
  cwd: process.cwd(),
  env: process.env,
  stdio: "inherit",
});
if (result.error) {
  console.error("MedDeck could not start: " + result.error.message);
  process.exit(1);
}
if (result.signal) {
  process.kill(process.pid, result.signal);
} else {
  process.exit(result.status === null ? 1 : result.status);
}
