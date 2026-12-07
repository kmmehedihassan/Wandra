// Central place for talking to the Django backend.
// Set REACT_APP_API_URL (e.g. in .env) to point at a deployed backend, or
// REACT_APP_DEMO=true to run without one: requests are then answered in the
// browser by src/demo/backend.js (used for the static GitHub Pages site).
import { demoRequest } from "./demo/backend";

export const DEMO_MODE = process.env.REACT_APP_DEMO === "true";

export const API_BASE = (
  process.env.REACT_APP_API_URL || "http://127.0.0.1:8000"
).replace(/\/+$/, "");

// Free hosts (e.g. Render) put the API to sleep when idle; start waking it as
// soon as the site opens so the first real request is fast.
if (!DEMO_MODE && typeof window !== "undefined" && process.env.NODE_ENV === "production") {
  fetch(`${API_BASE}/api/posts/categories/`).catch(() => {});
}

// Send a request to the backend (or the in-browser demo backend).
// Returns { status, data }; throws ApiError(status 0) if the server can't be reached.
async function send(path, { method = "GET", body, token } = {}) {
  if (DEMO_MODE) return demoRequest(path, { method, body, token });
  const isForm = typeof FormData !== "undefined" && body instanceof FormData;
  let resp;
  try {
    resp = await fetch(`${API_BASE}${path}`, {
      method,
      headers: {
        Accept: "application/json",
        ...(token ? { Authorization: `Token ${token}` } : {}),
        ...(body && !isForm ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? (isForm ? body : JSON.stringify(body)) : undefined,
    });
  } catch (e) {
    throw new ApiError("Could not reach the server. Check your connection and try again.", 0);
  }
  const data = resp.status === 204 ? null : await resp.json().catch(() => null);
  return { status: resp.status, data };
}

export function getToken() {
  return window.localStorage.getItem("authToken");
}

export function authHeaders(extra = {}) {
  const token = getToken();
  return token ? { ...extra, Authorization: `Token ${token}` } : { ...extra };
}

// Store the session returned by /auth/login or /auth/register.
// `userdata` keeps the shape the rest of the app already reads.
export function saveSession({ token, user }) {
  window.localStorage.setItem("authToken", token);
  window.localStorage.setItem("isAuthenticated", true);
  window.localStorage.setItem(
    "userdata",
    JSON.stringify({ username: user.username, useremail: user.email })
  );
  window.dispatchEvent(new Event("wandra:store"));
}

const SESSION_KEYS = ["authToken", "isAuthenticated", "userdata"];

export async function logout() {
  const token = getToken();
  if (token) {
    try {
      await send("/auth/logout", { method: "POST", token });
    } catch (e) {
      // Ignore network errors; the local session is cleared regardless.
    }
  }
  // End the session on this device.
  SESSION_KEYS.forEach((key) => window.localStorage.removeItem(key));
  window.dispatchEvent(new Event("wandra:store"));
}

// Turn a DRF error response into a single readable message.
export function errorMessage(data, fallback = "Something went wrong. Try again!") {
  if (!data) return fallback;
  if (typeof data === "string") return data;
  if (Array.isArray(data)) return data.length ? errorMessage(data[0], fallback) : fallback;
  if (data.detail) return data.detail;
  const first = Object.values(data)[0];
  return first === undefined ? fallback : errorMessage(first, fallback);
}

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

// JSON request to the backend with the auth token attached.
// Throws ApiError with a user-friendly message on failure.
// Pass a FormData `body` to upload files.
export async function apiFetch(path, { method = "GET", body } = {}) {
  const sentToken = getToken();
  const { status, data } = await send(path, { method, body, token: sentToken });
  if (status === 401 && sentToken) {
    // The token was revoked or expired: end the local session (once, even if
    // several requests fail together) and tell the user why.
    const message = "Your session has expired. Please log in again.";
    if (getToken() === sentToken) {
      SESSION_KEYS.forEach((key) => window.localStorage.removeItem(key));
      window.dispatchEvent(new Event("wandra:store"));
      window.dispatchEvent(new CustomEvent("wandra:notice", { detail: { message, tone: "error" } }));
    }
    throw new ApiError(message, 401);
  }
  if (status < 200 || status >= 300) throw new ApiError(errorMessage(data), status);
  return data;
}

// Like apiFetch but without a token, for login and registration.
export async function publicFetch(path, { method = "POST", body, fallback } = {}) {
  const { status, data } = await send(path, { method, body });
  if (status < 200 || status >= 300) throw new ApiError(errorMessage(data, fallback), status);
  return data;
}
