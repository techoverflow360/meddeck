const productionRuntime = process.env.NODE_ENV === "production" || process.env.VERCEL_ENV === "production";

// Local development runs over http, where browsers reject Secure cookies. Hosted
// production uses the stricter __Host- cookie prefix and Secure transport.
export const SESSION_COOKIE_SECURE = productionRuntime;
export const SESSION_COOKIE = SESSION_COOKIE_SECURE ? "__Host-meddeck_session" : "meddeck_session";
export const SERVER_MODE = "mongodb-atlas";
export const DEFAULT_SESSION_DAYS = 30;
export const MAX_SYNC_EVENTS = 100;

function required(name) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing required server environment variable: ${name}`);
  return value;
}

export function databaseConfig() {
  const uri = required("MONGODB_URI");
  if (!/^mongodb(?:\+srv)?:\/\//i.test(uri)) {
    throw new Error("MONGODB_URI must be a MongoDB connection string.");
  }
  let parsedUri;
  try {
    parsedUri = new URL(uri);
  } catch {
    throw new Error("MONGODB_URI must be a valid MongoDB connection string.");
  }
  if ([...parsedUri.searchParams.values()].some((value) => value.trim() === "")) {
    throw new Error("MONGODB_URI must not contain an empty connection option.");
  }
  const databaseName = (process.env.MONGODB_DATABASE || "meddeck").trim();
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(databaseName)) {
    throw new Error("MONGODB_DATABASE must contain only letters, numbers, underscores, or hyphens.");
  }
  return {
    uri,
    databaseName,
  };
}

export function passwordPepper() {
  const pepper = required("AUTH_PASSWORD_PEPPER");
  if (Buffer.byteLength(pepper, "utf8") < 32) {
    throw new Error("AUTH_PASSWORD_PEPPER must contain at least 32 bytes.");
  }
  return pepper;
}

export function sessionDays() {
  const parsed = Number.parseInt(process.env.SESSION_TTL_DAYS || `${DEFAULT_SESSION_DAYS}`, 10);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > 365) {
    throw new Error("SESSION_TTL_DAYS must be between 1 and 365.");
  }
  return parsed;
}

export function serverPort() {
  const parsed = Number.parseInt(process.env.PORT || "5001", 10);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > 65_535) {
    throw new Error("PORT must be a number between 1 and 65535.");
  }
  return parsed;
}

export function serverHost() {
  return (process.env.HOST || "0.0.0.0").trim() || "0.0.0.0";
}

export function trustProxySetting() {
  const source = process.env.TRUST_PROXY_HOPS;
  if (source === undefined || source.trim() === "") return productionRuntime ? 1 : false;
  const parsed = Number.parseInt(source, 10);
  if (!Number.isSafeInteger(parsed) || parsed < 0 || parsed > 5 || String(parsed) !== source.trim()) {
    throw new Error("TRUST_PROXY_HOPS must be a whole number between 0 and 5.");
  }
  return parsed === 0 ? false : parsed;
}

export function frontendOrigins() {
  const source = process.env.FRONTEND_ORIGINS || "http://127.0.0.1:4173,http://localhost:4173";
  const origins = new Set();
  for (const item of source.split(",")) {
    const value = item.trim();
    if (!value) continue;
    let url;
    try {
      url = new URL(value);
    } catch {
      throw new Error("FRONTEND_ORIGINS must contain valid comma-separated web origins.");
    }
    if (!["http:", "https:"].includes(url.protocol) || url.pathname !== "/" || url.search || url.hash) {
      throw new Error("FRONTEND_ORIGINS entries must be web origins without paths or query strings.");
    }
    origins.add(url.origin);
  }
  if (!origins.size) throw new Error("FRONTEND_ORIGINS must contain at least one origin.");
  return origins;
}
