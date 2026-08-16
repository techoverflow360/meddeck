const configuredApiBase = String(import.meta.env.VITE_API_URL || "").trim();

export const API_BASE_URL = configuredApiBase.replace(/\/+$/, "");

export function apiUrl(path) {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  return `${API_BASE_URL}${normalizedPath}`;
}

export class ApiError extends Error {
  constructor(message, { status = 0, code = "REQUEST_FAILED", payload = null } = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.payload = payload;
  }
}

async function responsePayload(response) {
  const contentType = response.headers.get("content-type") || "";
  if (!contentType.includes("application/json")) return null;
  try {
    return await response.json();
  } catch {
    return null;
  }
}

export async function apiFetch(path, options = {}) {
  const headers = new Headers(options.headers || {});
  headers.set("Accept", "application/json");
  const response = await fetch(apiUrl(path), {
    ...options,
    cache: options.cache || "no-store",
    credentials: "include",
    headers,
  });
  return response;
}

export async function apiRequest(path, options = {}) {
  const response = await apiFetch(path, options);
  const payload = await responsePayload(response);
  if (!response.ok) {
    throw new ApiError(
      payload?.message || payload?.error || "The request could not be completed.",
      {
        status: response.status,
        code: payload?.code || "REQUEST_FAILED",
        payload,
      },
    );
  }
  return payload ?? {};
}

export function postJson(path, body, options = {}) {
  const headers = new Headers(options.headers || {});
  headers.set("Content-Type", "application/json");
  return apiRequest(path, {
    ...options,
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}
