import { frontendOrigins } from "./config.js";

const SECURITY_HEADERS = {
  "Cache-Control": "no-store",
  "CDN-Cache-Control": "no-store",
  "Content-Type": "application/json; charset=utf-8",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
};

export class HttpError extends Error {
  constructor(status, message, code = undefined) {
    super(message);
    this.name = "HttpError";
    this.status = status;
    this.code = code;
  }
}

function errorSignals(error) {
  const queue = [error];
  const visited = new Set();
  const codes = new Set();
  const names = [];
  const messages = [];
  while (queue.length && visited.size < 40) {
    const value = queue.shift();
    if (typeof value === "string") {
      messages.push(value);
      continue;
    }
    if (!value || (typeof value !== "object" && typeof value !== "function") || visited.has(value)) continue;
    visited.add(value);
    if (value.code !== undefined) codes.add(String(value.code));
    if (value.codeName !== undefined) codes.add(String(value.codeName));
    if (value.name) names.push(String(value.name));
    if (value.message) messages.push(String(value.message));
    if (value.cause) queue.push(value.cause);
    if (value.reason) queue.push(value.reason);
    if (Array.isArray(value.errors)) queue.push(...value.errors);
    if (value.servers instanceof Map) {
      for (const server of value.servers.values()) queue.push(server?.error || server);
    }
  }
  return {
    codes,
    text: [...names, ...messages].join(" "),
  };
}

function databaseAvailabilityError(error) {
  const { codes, text } = errorSignals(error);
  let diagnosticCode = null;
  if (codes.has("DATABASE_SCHEMA_NOT_READY") || /DATABASE_SCHEMA_NOT_READY/.test(text)) {
    diagnosticCode = "DATABASE_SCHEMA_NOT_READY";
  } else if (codes.has("ERR_SSL_TLSV1_ALERT_INTERNAL_ERROR") || /tlsv1 alert internal error/i.test(text)) {
    diagnosticCode = "ATLAS_TLS_ERROR";
  } else if (codes.has("18") || codes.has("AuthenticationFailed") || /authentication failed/i.test(text)) {
    diagnosticCode = "ATLAS_AUTHENTICATION_FAILED";
  } else if (
    ["ENOTFOUND", "EAI_AGAIN", "EHOSTUNREACH", "ENETUNREACH", "ETIMEDOUT", "ETIMEOUT", "ECONNREFUSED", "ECONNRESET"]
      .some((code) => codes.has(code))
    || /querySrv|MongoServerSelectionError|MongoNetworkError|server selection timed out|connection (?:closed|reset)/i.test(text)
  ) {
    diagnosticCode = "ATLAS_UNREACHABLE";
  } else if (/Missing required server environment variable: MONGODB_URI|MONGODB_URI must be|MONGODB_DATABASE must/i.test(text)) {
    diagnosticCode = "DATABASE_CONFIGURATION_ERROR";
  } else if (/\bMongo(?:Server|Network|Parse|Runtime|Transaction)?Error\b|\bMongoDB\b/i.test(text)) {
    diagnosticCode = "DATABASE_OPERATION_FAILED";
  }
  if (!diagnosticCode) return null;
  return {
    diagnosticCode,
    code: "DATABASE_UNAVAILABLE",
    message: "The database is temporarily unavailable. Please try again shortly.",
  };
}

export function sendJson(response, status, payload, headers = {}) {
  for (const [name, value] of Object.entries({ ...SECURITY_HEADERS, ...headers })) {
    response.setHeader(name, value);
  }
  response.status(status).json(payload);
}

export function requireMethod(request, methods) {
  if (!methods.includes(request.method)) {
    throw new HttpError(405, "Method not allowed.", "METHOD_NOT_ALLOWED");
  }
}

export function requireSameOrigin(request) {
  const origin = request.headers.origin;
  if (!origin) {
    const fetchSite = String(request.headers["sec-fetch-site"] || "").toLowerCase();
    if (fetchSite && !["same-origin", "same-site", "none"].includes(fetchSite)) {
      throw new HttpError(403, "This request is not allowed from that website.", "ORIGIN_NOT_ALLOWED");
    }
    return;
  }
  let parsedOrigin;
  try {
    parsedOrigin = new URL(origin).origin;
  } catch {
    throw new HttpError(403, "Invalid request origin.", "INVALID_ORIGIN");
  }
  if (frontendOrigins().has(parsedOrigin)) return;
  const forwardedHost = String(request.headers["x-forwarded-host"] || request.headers.host || "")
    .split(",")[0]
    .trim()
    .toLowerCase();
  if (!forwardedHost || new URL(origin).host.toLowerCase() !== forwardedHost) {
    throw new HttpError(403, "This request is not allowed from that website.", "ORIGIN_NOT_ALLOWED");
  }
}

export async function readJson(request, maxBytes = 20_000) {
  const contentType = String(request.headers["content-type"] || "").toLowerCase();
  if (!contentType.includes("application/json")) {
    throw new HttpError(415, "Content-Type must be application/json.", "JSON_REQUIRED");
  }
  const declared = Number(request.headers["content-length"] || 0);
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new HttpError(413, "Request body is too large.", "BODY_TOO_LARGE");
  }

  let parsedBody;
  try {
    parsedBody = request.body;
  } catch {
    throw new HttpError(400, "Request body must be valid JSON.", "INVALID_JSON");
  }

  if (parsedBody && typeof parsedBody === "object" && !Buffer.isBuffer(parsedBody)) {
    const serialized = JSON.stringify(parsedBody);
    if (Buffer.byteLength(serialized, "utf8") > maxBytes) {
      throw new HttpError(413, "Request body is too large.", "BODY_TOO_LARGE");
    }
    return parsedBody;
  }

  if (typeof parsedBody === "string" || Buffer.isBuffer(parsedBody)) {
    const text = Buffer.isBuffer(parsedBody) ? parsedBody.toString("utf8") : parsedBody;
    if (Buffer.byteLength(text, "utf8") > maxBytes) {
      throw new HttpError(413, "Request body is too large.", "BODY_TOO_LARGE");
    }
    try {
      return JSON.parse(text || "{}");
    } catch {
      throw new HttpError(400, "Request body must be valid JSON.", "INVALID_JSON");
    }
  }

  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > maxBytes) throw new HttpError(413, "Request body is too large.", "BODY_TOO_LARGE");
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
  } catch {
    throw new HttpError(400, "Request body must be valid JSON.", "INVALID_JSON");
  }
}

export function apiEndpoint(methods, handler, { sameOrigin = false } = {}) {
  return async function endpoint(request, response) {
    try {
      requireMethod(request, methods);
      if (sameOrigin) requireSameOrigin(request);
      await handler(request, response);
    } catch (error) {
      if (response.headersSent) return;
      if (error instanceof HttpError) {
        sendJson(response, error.status, {
          error: error.message,
          ...(error.code ? { code: error.code } : {}),
        }, {
          ...(error.status === 405 ? { Allow: methods.join(", ") } : {}),
          ...(error.status === 503 ? { "Retry-After": "15" } : {}),
        });
        return;
      }
      const databaseError = databaseAvailabilityError(error);
      if (databaseError) {
        console.error("MedDeck database availability error", {
          diagnosticCode: databaseError.diagnosticCode,
          name: typeof error?.name === "string" ? error.name : "Error",
          code: typeof error?.code === "string" || typeof error?.code === "number" ? String(error.code) : undefined,
        });
        sendJson(response, 503, {
          error: databaseError.message,
          code: databaseError.code,
        }, { "Retry-After": "15" });
        return;
      }
      console.error("MedDeck API error", {
        name: typeof error?.name === "string" ? error.name : "Error",
        code: typeof error?.code === "string" || typeof error?.code === "number" ? String(error.code) : undefined,
      });
      sendJson(response, 500, {
        error: "Something went wrong. Please try again.",
        code: "SERVER_ERROR",
      });
    }
  };
}
