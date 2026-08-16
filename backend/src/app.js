import compression from "compression";
import express from "express";
import { frontendOrigins, trustProxySetting } from "./lib/config.js";
import { HttpError, sendJson } from "./lib/http.js";
import authRouter from "./routes/auth.js";
import healthRouter from "./routes/health.js";
import studyRouter, { bootstrapHandler, exportHandler, syncHandler } from "./routes/study.js";

const JSON_LIMIT = "250kb";
const AUTH_WINDOW_MS = 15 * 60 * 1000;
const AUTH_ATTEMPT_LIMIT = 20;
const AUTH_ENTRY_LIMIT = 5_000;
const AUTH_CLEANUP_INTERVAL_MS = 60 * 1000;

function appendVary(response, value) {
  const existing = String(response.getHeader("Vary") || "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  if (!existing.includes(value)) existing.push(value);
  response.setHeader("Vary", existing.join(", "));
}

function securityHeaders(request, response, next) {
  response.setHeader("Content-Security-Policy", "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
  response.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  response.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
  response.setHeader("Permissions-Policy", "camera=(), geolocation=(), microphone=(), payment=(), usb=()");
  response.setHeader("Referrer-Policy", "no-referrer");
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("X-Frame-Options", "DENY");
  if (request.secure) {
    response.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
  next();
}

function corsMiddleware(allowedOrigins) {
  return function cors(request, response, next) {
    const origin = request.headers.origin;
    if (!origin) {
      if (request.method === "OPTIONS") {
        response.status(204).end();
        return;
      }
      next();
      return;
    }

    let normalizedOrigin;
    try {
      normalizedOrigin = new URL(origin).origin;
    } catch {
      sendJson(response, 403, { error: "This website is not allowed to use the API.", code: "ORIGIN_NOT_ALLOWED" });
      return;
    }
    if (normalizedOrigin !== origin || !allowedOrigins.has(normalizedOrigin)) {
      sendJson(response, 403, { error: "This website is not allowed to use the API.", code: "ORIGIN_NOT_ALLOWED" });
      return;
    }

    response.setHeader("Access-Control-Allow-Origin", normalizedOrigin);
    response.setHeader("Access-Control-Allow-Credentials", "true");
    response.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    response.setHeader("Access-Control-Allow-Headers", "Content-Type");
    response.setHeader("Access-Control-Expose-Headers", "Content-Disposition");
    response.setHeader("Access-Control-Max-Age", "600");
    appendVary(response, "Origin");
    if (request.method === "OPTIONS") {
      response.status(204).end();
      return;
    }
    next();
  };
}

export function createAuthRateLimiter({
  limit = AUTH_ATTEMPT_LIMIT,
  windowMs = AUTH_WINDOW_MS,
  entryLimit = AUTH_ENTRY_LIMIT,
  cleanupIntervalMs = AUTH_CLEANUP_INTERVAL_MS,
  now = () => Date.now(),
} = {}) {
  const entries = new Map();
  let nextCleanupAt = 0;
  return function authRateLimiter(request, response, next) {
    if (request.method !== "POST") {
      next();
      return;
    }
    const timestamp = now();
    const key = `${request.ip || request.socket?.remoteAddress || "unknown"}:${request.path}`;
    if (timestamp >= nextCleanupAt) {
      for (const [storedKey, stored] of entries) {
        if (timestamp >= stored.resetAt) entries.delete(storedKey);
      }
      nextCleanupAt = timestamp + cleanupIntervalMs;
    }

    let entry = entries.get(key);
    if (!entry || timestamp >= entry.resetAt) {
      if (!entry && entries.size >= entryLimit) {
        sendJson(response, 429, {
          error: "Too many sign-in attempts are being processed. Wait a few minutes and try again.",
          code: "RATE_LIMITED",
        }, { "Retry-After": String(Math.max(1, Math.ceil(windowMs / 1000))) });
        return;
      }
      entry = { count: 0, resetAt: timestamp + windowMs };
    }
    entry.count += 1;
    entries.set(key, entry);

    const remaining = Math.max(0, limit - entry.count);
    const retryAfter = Math.max(1, Math.ceil((entry.resetAt - timestamp) / 1000));
    response.setHeader("RateLimit-Limit", String(limit));
    response.setHeader("RateLimit-Remaining", String(remaining));
    response.setHeader("RateLimit-Reset", String(retryAfter));
    if (entry.count > limit) {
      sendJson(response, 429, {
        error: "Too many attempts. Wait a few minutes and try again.",
        code: "RATE_LIMITED",
      }, { "Retry-After": String(retryAfter) });
      return;
    }
    next();
  };
}

export function createApp() {
  const app = express();
  const allowedOrigins = frontendOrigins();
  const authRateLimiter = createAuthRateLimiter();

  app.disable("x-powered-by");
  app.set("trust proxy", trustProxySetting());
  app.use(securityHeaders);
  app.use(corsMiddleware(allowedOrigins));
  app.use(compression());
  app.use(express.json({ limit: JSON_LIMIT, strict: true, type: "application/json" }));

  app.use("/api/auth/login", authRateLimiter);
  app.use("/api/auth/register", authRateLimiter);
  app.use("/api/auth", authRouter);
  app.use("/api/health", healthRouter);
  app.use("/api/study", studyRouter);

  // Compatibility aliases preserve progress sync for existing MedDeck clients.
  app.all("/api/bootstrap", bootstrapHandler);
  app.all("/api/sync", syncHandler);
  app.all("/api/export", exportHandler);

  app.get("/", (_request, response) => {
    sendJson(response, 200, {
      ok: true,
      name: "MedDeck API",
      health: "/api/health",
    });
  });

  app.use((request, response) => {
    sendJson(response, 404, {
      error: "The requested API route does not exist.",
      code: "NOT_FOUND",
      path: request.path,
    });
  });

  app.use((error, _request, response, _next) => {
    if (response.headersSent) return;
    if (error?.type === "entity.too.large") {
      sendJson(response, 413, { error: "Request body is too large.", code: "BODY_TOO_LARGE" });
      return;
    }
    if (error instanceof SyntaxError && "body" in error) {
      sendJson(response, 400, { error: "Request body must be valid JSON.", code: "INVALID_JSON" });
      return;
    }
    if (error instanceof HttpError) {
      sendJson(response, error.status, {
        error: error.message,
        ...(error.code ? { code: error.code } : {}),
      });
      return;
    }
    console.error("MedDeck request error", {
      name: typeof error?.name === "string" ? error.name : "Error",
      code: error?.code === undefined ? undefined : String(error.code),
    });
    sendJson(response, 500, { error: "Something went wrong. Please try again.", code: "SERVER_ERROR" });
  });

  return app;
}

export default createApp();
