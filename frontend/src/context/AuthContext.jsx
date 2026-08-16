import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { ApiError, apiRequest, postJson } from "../api/client.js";

export const USERNAME_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9._-]{3,30}[A-Za-z0-9])$/;
export const USERNAME_HELP = "Use 5–32 characters: letters, numbers, dot, underscore or hyphen.";
export const PASSWORD_HELP = "Use 5–128 characters.";

const AuthContext = createContext(null);

function normalizedCredentials(username, password) {
  const cleanUsername = String(username || "").normalize("NFKC").trim();
  const cleanPassword = String(password || "");
  if (!USERNAME_PATTERN.test(cleanUsername)) {
    throw new Error("Enter a valid username. Use 5–32 allowed characters.");
  }
  const passwordLength = [...cleanPassword].length;
  if (passwordLength < 5 || passwordLength > 128) {
    throw new Error("Enter a password containing 5–128 characters.");
  }
  return { username: cleanUsername, password: cleanPassword };
}

function friendlyAuthError(error, action = "login") {
  if (error instanceof ApiError) {
    if (error.code === "USER_NOT_FOUND") return "No account was found for that username.";
    if (error.code === "INCORRECT_PASSWORD") return "The password is incorrect.";
    if (error.status === 401 && action === "login") return "The username or password is incorrect.";
    if (error.status === 409 || error.code === "USERNAME_TAKEN") {
      return "That username is already taken. Choose a different username.";
    }
    if (error.status === 429) return "Too many attempts. Wait a few minutes and try again.";
    if (error.status >= 500) return "Account access is temporarily unavailable. Please try again shortly.";
    if (error.message) return error.message;
  }
  if (error instanceof TypeError) return "The server could not be reached. Check that the backend is running.";
  return error?.message || "The request could not be completed.";
}

export function AuthProvider({ children }) {
  const [status, setStatus] = useState("checking");
  const [user, setUser] = useState(null);
  const [serverMode, setServerMode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const checkSession = useCallback(async () => {
    setStatus("checking");
    setError("");
    try {
      const payload = await apiRequest("/api/auth/me");
      if (payload.authenticated && payload.user?.id && payload.user?.username) {
        setUser(payload.user);
        setServerMode(payload.serverMode || "");
        setStatus("authenticated");
        return payload.user;
      }
      setUser(null);
      setStatus("anonymous");
      return null;
    } catch (requestError) {
      if (requestError instanceof ApiError && requestError.status === 401) {
        setUser(null);
        setServerMode(requestError.payload?.serverMode || "");
        setStatus("anonymous");
        return null;
      }
      setUser(null);
      setStatus("anonymous");
      setError(friendlyAuthError(requestError, "session"));
      return null;
    }
  }, []);

  useEffect(() => {
    void checkSession();
  }, [checkSession]);

  const authenticate = useCallback(async (action, username, password) => {
    setError("");
    setBusy(true);
    try {
      const credentials = normalizedCredentials(username, password);
      const payload = await postJson(`/api/auth/${action}`, credentials);
      if (!payload.authenticated || !payload.user?.id || !payload.user?.username) {
        throw new Error("Account access could not be completed.");
      }
      setUser(payload.user);
      setServerMode(payload.serverMode || "");
      setStatus("authenticated");
      return payload.user;
    } catch (requestError) {
      const message = friendlyAuthError(requestError, action);
      setError(message);
      setStatus("anonymous");
      throw Object.assign(new Error(message), {
        code: requestError?.code,
        status: requestError?.status,
      });
    } finally {
      setBusy(false);
    }
  }, []);

  const login = useCallback(
    (username, password) => authenticate("login", username, password),
    [authenticate],
  );

  const register = useCallback(
    (username, password) => authenticate("register", username, password),
    [authenticate],
  );

  const logout = useCallback(async () => {
    setBusy(true);
    setError("");
    try {
      await apiRequest("/api/auth/logout", { method: "POST" });
      setUser(null);
      setStatus("anonymous");
      setServerMode("");
    } catch (requestError) {
      const message = friendlyAuthError(requestError, "logout");
      setError(message);
      throw new Error(message);
    } finally {
      setBusy(false);
    }
  }, []);

  const value = useMemo(() => ({
    status,
    user,
    access: user ? { user, serverMode } : null,
    serverMode,
    error,
    busy,
    login,
    register,
    logout,
    retry: checkSession,
    clearError: () => setError(""),
  }), [status, user, serverMode, error, busy, login, register, logout, checkSession]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside AuthProvider.");
  return context;
}
