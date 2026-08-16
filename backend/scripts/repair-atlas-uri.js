import { chmod, readFile, rename, writeFile } from "node:fs/promises";
import { ensureAtlasAppName, environmentValueFromLine } from "./atlas-uri-tools.js";

const environmentPath = new URL("../.env", import.meta.url);
const temporaryPath = new URL(`../.env.tmp-${process.pid}`, import.meta.url);
const source = await readFile(environmentPath, "utf8");
const lines = source.split(/\r?\n/);
const index = lines.findIndex((line) => /^\s*MONGODB_URI\s*=/.test(line));

if (index === -1) {
  console.error("MONGODB_URI is missing from backend/.env.");
  process.exit(1);
}

const rawValue = environmentValueFromLine(lines[index]);
const unquoted = rawValue.length >= 2
  && rawValue[0] === rawValue.at(-1)
  && ["\"", "'"].includes(rawValue[0])
  ? rawValue.slice(1, -1)
  : rawValue;

let uri;
try {
  uri = new URL(unquoted);
} catch {
  console.error("MONGODB_URI in backend/.env is not a valid URL.");
  process.exit(1);
}
if (!/^mongodb(?:\+srv)?:$/.test(uri.protocol)) {
  console.error("MONGODB_URI must use mongodb:// or mongodb+srv://.");
  process.exit(1);
}
if (!uri.username || !uri.password || !uri.hostname) {
  console.error("MONGODB_URI must contain a database username, password, and cluster address.");
  process.exit(1);
}

ensureAtlasAppName(uri);
lines[index] = `MONGODB_URI=${uri.toString()}`;

await writeFile(temporaryPath, lines.join("\n"), { encoding: "utf8", mode: 0o600 });
await chmod(temporaryPath, 0o600);
await rename(temporaryPath, environmentPath);
await chmod(environmentPath, 0o600);
console.log("The Atlas connection URI was repaired without changing or displaying its credentials.");
