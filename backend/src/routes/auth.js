import { randomUUID } from "node:crypto";
import { Router } from "express";
import {
  authenticatedUser,
  createSession,
  clearSession,
  findUserByNormalizedUsername,
  normalizeUsername,
  publicUser,
} from "../lib/auth.js";
import { SERVER_MODE } from "../lib/config.js";
import { apiEndpoint, HttpError, readJson, sendJson } from "../lib/http.js";
import { mongoCollections } from "../lib/mongodb.js";
import {
  consumePasswordTiming,
  hashPassword,
  validatePassword,
  verifyPassword,
} from "../lib/password.js";

export const meHandler = apiEndpoint(["GET"], async (request, response) => {
  const user = await authenticatedUser(request, response, { required: false });
  if (!user) {
    sendJson(response, 401, {
      authenticated: false,
      user: null,
      serverMode: SERVER_MODE,
    });
    return;
  }
  sendJson(response, 200, {
    authenticated: true,
    user: publicUser(user),
    serverMode: SERVER_MODE,
  });
});

export const registerHandler = apiEndpoint(["POST"], async (request, response) => {
  const existingSession = await authenticatedUser(request, response, { required: false, slide: false });
  if (existingSession) {
    throw new HttpError(409, "You are already signed in.", "ALREADY_AUTHENTICATED");
  }

  const body = await readJson(request);
  const { username, normalized } = normalizeUsername(body.username);
  const passwordError = validatePassword(body.password);
  if (passwordError) throw new HttpError(400, passwordError, "INVALID_PASSWORD");

  const passwordHash = await hashPassword(body.password);
  const now = new Date();
  const user = {
    _id: randomUUID(),
    username,
    usernameNormalized: normalized,
    passwordHash,
    createdAt: now,
    updatedAt: now,
  };

  try {
    const { users } = await mongoCollections();
    await users.insertOne(user);
  } catch (error) {
    if (error?.code === 11000) {
      throw new HttpError(409, "That username is already in use.", "USERNAME_TAKEN");
    }
    throw error;
  }

  await createSession(user._id, response);
  sendJson(response, 201, {
    authenticated: true,
    user: publicUser(user),
    serverMode: SERVER_MODE,
  });
}, { sameOrigin: true });

export const loginHandler = apiEndpoint(["POST"], async (request, response) => {
  const existingSession = await authenticatedUser(request, response, { required: false, slide: false });
  if (existingSession) {
    sendJson(response, 200, {
      authenticated: true,
      user: publicUser(existingSession),
      serverMode: SERVER_MODE,
    });
    return;
  }

  const body = await readJson(request);
  const { normalized } = normalizeUsername(body.username);
  const passwordError = validatePassword(body.password);
  if (passwordError) throw new HttpError(400, passwordError, "INVALID_PASSWORD");

  const user = await findUserByNormalizedUsername(normalized);
  if (!user) {
    await consumePasswordTiming(body.password.slice(0, 512));
    throw new HttpError(401, "No account was found for that username.", "USER_NOT_FOUND");
  }
  if (!await verifyPassword(body.password, user.passwordHash)) {
    throw new HttpError(401, "The password is incorrect.", "INCORRECT_PASSWORD");
  }

  await createSession(user.id, response);
  sendJson(response, 200, {
    authenticated: true,
    user: publicUser(user),
    serverMode: SERVER_MODE,
  });
}, { sameOrigin: true });

export const logoutHandler = apiEndpoint(["POST"], async (request, response) => {
  await clearSession(request, response);
  sendJson(response, 200, { authenticated: false, ok: true });
}, { sameOrigin: true });

const router = Router();
router.all("/me", meHandler);
router.all("/register", registerHandler);
router.all("/login", loginHandler);
router.all("/logout", logoutHandler);

export default router;
