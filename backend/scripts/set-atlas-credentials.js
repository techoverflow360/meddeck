import { chmod, readFile, rename, writeFile } from "node:fs/promises";
import { ensureAtlasAppName, environmentValueFromLine } from "./atlas-uri-tools.js";

const username = process.env.MEDDECK_DB_USERNAME;
const password = process.env.MEDDECK_DB_PASSWORD;
if (!username || !password) {
  console.error("Set MEDDECK_DB_USERNAME and MEDDECK_DB_PASSWORD before running this command.");
  process.exit(1);
}

const environmentPath = new URL("../.env", import.meta.url);
const temporaryPath = new URL(`../.env.tmp-${process.pid}`, import.meta.url);
const source = await readFile(environmentPath, "utf8");
const lines = source.split(/\r?\n/);
const index = lines.findIndex((line) => /^\s*MONGODB_URI\s*=/.test(line));
if (index === -1) {
  console.error("MONGODB_URI is missing from backend/.env.");
  process.exit(1);
}

// Split only at the first equals sign. MongoDB query parameters also contain
// equals signs (for example ?appName=Cluster0) and must remain intact.
const rawValue = environmentValueFromLine(lines[index]);
const unquoted = rawValue.length >= 2 && rawValue[0] === rawValue.at(-1) && ["\"", "'"].includes(rawValue[0])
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

uri.username = username;
uri.password = password;
ensureAtlasAppName(uri);
lines[index] = `MONGODB_URI=${uri.toString()}`;

await writeFile(temporaryPath, lines.join("\n"), { encoding: "utf8", mode: 0o600 });
await chmod(temporaryPath, 0o600);
await rename(temporaryPath, environmentPath);
await chmod(environmentPath, 0o600);
console.log("Atlas database credentials were updated in backend/.env without changing the cluster address.");
