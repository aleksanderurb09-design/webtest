/**
 * Wspólny klient API SchoolMate (dla aplikacji głównej, panelu admina i przyszłego widgetu).
 *
 * Bezpieczeństwo tokena po stronie klienta (cross-origin GitHub Pages -> tunel HTTPS):
 * - Token sesji (HMAC-SHA256 z ograniczonym TTL) trafia do sessionStorage zamiast localStorage,
 *   dzięki czemu znika po zamknięciu karty i jest wysyłany jako Authorization: Bearer <token>.
<<<<<<< HEAD
=======
 * - Ponieważ każdy skrypt uruchomiony w originie strony może odczytać sessionStorage (ryzyko XSS),
 *   frontend nie ładuje obcych skryptów/analityki i sanityzuje treść Markdown przez escapeHtml.
>>>>>>> 82461f2dd50e681f7b9dc86bcc0ee77cec3e3224
 * - Przy odpowiedzi 401 token jest natychmiast usuwany i wymuszane jest ponowne logowanie.
 */
export function getApiBase() {
  return String(window.SCHOOLMATE_API_BASE || "").replace(/\/+$/, "");
}

export function apiUrl(path) {
  const base = getApiBase();
  return `${base}${path.startsWith("/") ? path : `/${path}`}`;
}

function isRemoteHosting() {
  const proto = String(window.location.protocol || "").toLowerCase();
  const host = String(window.location.hostname || "").toLowerCase();
  return host.endsWith(".github.io") || (proto === "https:" && Boolean(host));
}

export async function loadRuntimeConfig() {
  let data = null;
  try {
    const res = await fetchWithTimeout(
      `./config.json?t=${Date.now()}`,
      {
        method: "GET",
        cache: "no-store",
        headers: {
          "Cache-Control": "no-cache, no-store, must-revalidate",
          Pragma: "no-cache",
        },
      },
      6000,
    );
    if (res.ok) {
      data = await res.json();
    }
  } catch {
    data = null;
  }

  const rawUrl = data && typeof data.apiUrl === "string" ? data.apiUrl.trim().replace(/\/+$/, "") : "";
  if (rawUrl) {
    let parsed;
    try {
      parsed = new URL(rawUrl);
    } catch {
      throw makeUnavailableError();
    }
    if (!["https:", "http:"].includes(parsed.protocol)) {
      throw makeUnavailableError();
    }
    window.SCHOOLMATE_API_BASE = rawUrl;
    return rawUrl;
  }

  const fallback = getApiBase();
  if (fallback) {
    return fallback;
  }

  // Na zewnętrznym hostingu (np. GitHub Pages) brak lub pusty apiUrl oznacza brak skonfigurowanego tunelu.
  if (isRemoteHosting()) {
    throw makeUnavailableError();
  }
  return "";
}

const TOKEN_STORAGE_KEY = "schoolmate_session_token";
const UNAVAILABLE_STATUSES = new Set([502, 503, 504]);
const SERVICE_UNAVAILABLE_MSG = "Usługa SchoolMate jest chwilowo niedostępna.";

export function getStoredToken() {
  try {
    return sessionStorage.getItem(TOKEN_STORAGE_KEY) || "";
  } catch {
    return "";
  }
}

export function setStoredToken(token) {
  try {
    if (token) sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
    else sessionStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    /* ignore storage errors */
  }
}

function makeUnavailableError() {
  const err = new Error(SERVICE_UNAVAILABLE_MSG);
  err.isServiceUnavailable = true;
  return err;
}

function handleUnauthorized(status) {
  if (status === 401) {
    setStoredToken("");
    window.dispatchEvent(new CustomEvent("schoolmate:unauthorized"));
<<<<<<< HEAD
=======
  }
}

async function parseError(res) {
  const ctype = res.headers.get("content-type") || "";
  if (ctype.includes("application/json")) {
    try {
      const data = await res.json();
      if (data && data.detail) return data.detail;
    } catch {
      /* fallback below */
    }
  }
  if (UNAVAILABLE_STATUSES.has(res.status)) {
    return SERVICE_UNAVAILABLE_MSG;
  }
  return `Błąd serwera (${res.status})`;
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 12000) {
  const controller = new AbortController();
  const timer = timeoutMs > 0 ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } catch {
    throw makeUnavailableError();
  } finally {
    if (timer) clearTimeout(timer);
>>>>>>> 82461f2dd50e681f7b9dc86bcc0ee77cec3e3224
  }
}

async function parseError(res) {
  const ctype = res.headers.get("content-type") || "";
  if (ctype.includes("application/json")) {
    try {
      const data = await res.json();
      if (data && data.detail) return data.detail;
    } catch {
      /* fallback below */
    }
  }
  if (UNAVAILABLE_STATUSES.has(res.status)) {
    return SERVICE_UNAVAILABLE_MSG;
  }
  return `Błąd serwera (${res.status})`;
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 12000) {
  const controller = new AbortController();
  const timer = timeoutMs > 0 ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } catch {
    throw makeUnavailableError();
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function loadRuntimeConfig() {
  // Lokalny serwer deweloperski zawsze korzysta z własnego originu,
  // dzięki czemu nie kieruje zapytań do nieaktualnego tunelu z config.json.
  if (!isRemoteHosting()) {
    window.SCHOOLMATE_API_BASE = "";
    return "";
  }

  let data = null;
  try {
    const res = await fetchWithTimeout(
      `./config.json?t=${Date.now()}`,
      {
        method: "GET",
        cache: "no-store",
        headers: {
          "Cache-Control": "no-cache, no-store, must-revalidate",
          Pragma: "no-cache",
        },
      },
      6000,
    );
    if (res.ok) {
      data = await res.json();
    }
  } catch {
    data = null;
  }

  const rawUrl = data && typeof data.apiUrl === "string" ? data.apiUrl.trim().replace(/\/+$/, "") : "";
  if (rawUrl) {
    let parsed;
    try {
      parsed = new URL(rawUrl);
    } catch {
      throw makeUnavailableError();
    }
    if (!["https:", "http:"].includes(parsed.protocol)) {
      throw makeUnavailableError();
    }
    window.SCHOOLMATE_API_BASE = rawUrl;
    return rawUrl;
  }

  const fallback = getApiBase();
  if (fallback) {
    return fallback;
  }

  throw makeUnavailableError();
}

export async function apiFetch(path, options = {}) {
  const headers = new Headers(options.headers || {});
  const token = getStoredToken();
  if (token && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  if (options.body && !(options.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const timeoutMs = options.timeoutMs ?? 12000;
  const fetchOpts = { ...options, headers, credentials: "include" };
  delete fetchOpts.timeoutMs;

  const res = await fetchWithTimeout(apiUrl(path), fetchOpts, timeoutMs);

  if (!res.ok) {
    if (res.status === 503 && (res.headers.get("content-type") || "").includes("application/json")) {
      const msg = await parseError(res);
      const err = new Error(msg);
      err.status = 503;
      err.isOverloaded = true;
      throw err;
    }
    if (UNAVAILABLE_STATUSES.has(res.status)) {
      const err = makeUnavailableError();
      err.status = res.status;
      throw err;
    }
    handleUnauthorized(res.status);
    const msg = await parseError(res);
    const err = new Error(msg);
    err.status = res.status;
    err.isUnauthorized = res.status === 401;
    throw err;
  }
  const ctype = res.headers.get("content-type") || "";
  return ctype.includes("application/json") ? res.json() : res.text();
}

export async function fetchAuthorizedBlob(path, timeoutMs = 25000) {
  const headers = new Headers();
  const token = getStoredToken();
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  const res = await fetchWithTimeout(
    apiUrl(path),
    { method: "GET", headers, credentials: "include" },
    timeoutMs,
  );
  if (!res.ok) {
<<<<<<< HEAD
=======
    if (res.status === 503 && (res.headers.get("content-type") || "").includes("application/json")) {
      const msg = await parseError(res);
      const err = new Error(msg);
      err.status = 503;
      err.isOverloaded = true;
      throw err;
    }
>>>>>>> 82461f2dd50e681f7b9dc86bcc0ee77cec3e3224
    if (UNAVAILABLE_STATUSES.has(res.status)) {
      const err = makeUnavailableError();
      err.status = res.status;
      throw err;
    }
    handleUnauthorized(res.status);
    const msg = await parseError(res);
    const err = new Error(msg);
    err.status = res.status;
    err.isUnauthorized = res.status === 401;
    throw err;
  }
  return res.blob();
}

export async function streamChat({ question, history, devMode, onStatus }) {
  const headers = new Headers({ "Content-Type": "application/json" });
  const token = getStoredToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);

  const res = await fetchWithTimeout(
    apiUrl("/api/chat/stream"),
    {
      method: "POST",
      headers,
      credentials: "include",
      body: JSON.stringify({ question, history, dev_mode: Boolean(devMode) }),
    },
    180000,
  );

  if (!res.ok) {
    if (res.status === 503 && (res.headers.get("content-type") || "").includes("application/json")) {
      const msg = await parseError(res);
      const err = new Error(msg);
      err.status = 503;
      err.isOverloaded = true;
      throw err;
    }
    if (UNAVAILABLE_STATUSES.has(res.status)) {
      const err = makeUnavailableError();
      err.status = res.status;
      throw err;
    }
    handleUnauthorized(res.status);
    const msg = await parseError(res);
    const err = new Error(msg);
    err.status = res.status;
    err.isUnauthorized = res.status === 401;
    throw err;
  }

  let reader;
  try {
    reader = res.body.getReader();
  } catch {
    throw makeUnavailableError();
  }
  const decoder = new TextDecoder("utf-8");
  let buffer = "";
  let finalResult = null;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const frames = buffer.split("\n\n");
      buffer = frames.pop() || "";

      for (const frame of frames) {
        let eventType = "message";
        let dataRaw = "";
        for (const line of frame.split("\n")) {
          if (line.startsWith("event:")) eventType = line.slice(6).trim();
          else if (line.startsWith("data:")) dataRaw += line.slice(5).trim();
        }
        if (!dataRaw) continue;
        const parsed = JSON.parse(dataRaw);
        if (eventType === "status" && onStatus) onStatus(parsed);
        else if (eventType === "result") finalResult = parsed;
        else if (eventType === "error") {
          const status = parsed.status_code || 500;
          handleUnauthorized(status);
          const err = new Error(parsed.detail || "Błąd generowania odpowiedzi.");
          err.status = status;
          err.isUnauthorized = status === 401;
          throw err;
        }
      }
    }
  } catch (err) {
    if (err && (err.status || err.isServiceUnavailable || err.isUnauthorized)) {
      throw err;
    }
    throw makeUnavailableError();
  }

  if (!finalResult) {
    throw new Error("Serwer nie zwrócił kompletnej odpowiedzi.");
  }
  return finalResult;
}
