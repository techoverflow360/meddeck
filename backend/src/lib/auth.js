import { createHash, randomBytes } from "node:crypto";
import { SESSION_COOKIE, SESSION_COOKIE_SECURE, sessionDays } from "./config.js";
import { HttpError } from "./http.js";
import { mongoCollections } from "./mongodb.js";

const USERNAME_PATTERN = /^(?=.{5,32}$)[A-Za-z0-9][A-Za-z0-9._-]*[A-Za-z0-9]$/;

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

function parseCookies(header = "") {
  const cookies = new Map();
  for (const item of String(header).split(";")) {
    const separator = item.indexOf("=");
    if (separator < 1) continue;
    const name = item.slice(0, separator).trim();
    const value = item.slice(separator + 1).trim();
    if (name) cookies.set(name, value);
  }
  return cookies;
}

function sessionCookie(token, maxAge) {
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly;${SESSION_COOKIE_SECURE ? " Secure;" : ""} SameSite=Lax; Max-Age=${maxAge}`;
}

export function normalizeUsername(value) {
  if (typeof value !== "string") throw new HttpError(400, "Enter a username.", "INVALID_USERNAME");
  const username = value.normalize("NFKC").trim();
  if (!USERNAME_PATTERN.test(username)) {
    throw new HttpError(
      400,
      "Username must be 5–32 characters, use only letters, numbers, dots, underscores, or hyphens, and start and end with a letter or number.",
      "INVALID_USERNAME",
    );
  }
  return { username, normalized: username.toLowerCase() };
}

export function publicUser(row) {
  return { id: row.id || row._id, username: row.username };
}

export async function findUserByNormalizedUsername(normalized) {
  const { users } = await mongoCollections();
  const user = await users.findOne(
    { usernameNormalized: normalized },
    { projection: { username: 1, usernameNormalized: 1, passwordHash: 1, createdAt: 1 } },
  );
  return user ? { ...user, id: user._id } : null;
}

export async function createSession(userId, response) {
  const { sessions } = await mongoCollections();
  const token = randomBytes(32).toString("base64url");
  const tokenHash = sha256(token);
  const days = sessionDays();
  const now = new Date();
  const expires = new Date(now.getTime() + days * 86400_000);
  await sessions.insertOne({
    _id: tokenHash,
    userId,
    createdAt: now,
    lastSeenAt: now,
    expiresAt: expires,
  });
  response.setHeader("Set-Cookie", sessionCookie(token, days * 86400));
}

export async function clearSession(request, response) {
  const token = parseCookies(request.headers.cookie).get(SESSION_COOKIE);
  try {
    if (token) {
      const { sessions } = await mongoCollections();
      await sessions.deleteOne({ _id: sha256(token) });
    }
  } finally {
    response.setHeader("Set-Cookie", `${sessionCookie("", 0)}; Expires=Thu, 01 Jan 1970 00:00:00 GMT`);
  }
}

export async function authenticatedUser(request, response, { required = true, slide = true } = {}) {
  const token = parseCookies(request.headers.cookie).get(SESSION_COOKIE);
  if (!token || token.length < 32 || token.length > 128) {
    if (required) throw new HttpError(401, "Sign in is required.", "AUTH_REQUIRED");
    return null;
  }
  const tokenHash = sha256(token);
  const { sessions, users } = await mongoCollections();
  const now = new Date();
  const session = await sessions.findOne({ _id: tokenHash, expiresAt: { $gt: now } });
  if (!session) {
    await sessions.deleteOne({ _id: tokenHash });
    response.setHeader("Set-Cookie", `${sessionCookie("", 0)}; Expires=Thu, 01 Jan 1970 00:00:00 GMT`);
    if (required) throw new HttpError(401, "Your session has expired. Sign in again.", "SESSION_EXPIRED");
    return null;
  }

  const user = await users.findOne(
    { _id: session.userId },
    { projection: { username: 1, usernameNormalized: 1, createdAt: 1 } },
  );
  if (!user) {
    await sessions.deleteOne({ _id: tokenHash });
    response.setHeader("Set-Cookie", `${sessionCookie("", 0)}; Expires=Thu, 01 Jan 1970 00:00:00 GMT`);
    if (required) throw new HttpError(401, "Sign in is required.", "AUTH_REQUIRED");
    return null;
  }

  if (slide) {
    const days = sessionDays();
    await sessions.updateOne(
      { _id: tokenHash, expiresAt: { $gt: now } },
      { $set: { lastSeenAt: now, expiresAt: new Date(now.getTime() + days * 86400_000) } },
    );
    response.setHeader("Set-Cookie", sessionCookie(token, days * 86400));
  }
  return { ...user, id: user._id };
}
