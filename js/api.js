/**
 * Wspólny klient API SchoolMate (dla aplikacji głównej, panelu admina i przyszłego widgetu).
 */
export function getApiBase() {
  return String(window.SCHOOLMATE_API_BASE || "").replace(/\/+$/, "");
}

export function apiUrl(path) {
  const base = getApiBase();
  return `${base}${path.startsWith("/") ? path : `/${path}`}`;
}

const TOKEN_STORAGE_KEY = "schoolmate_session_token";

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

async function parseError(res) {
  try {
    const data = await res.json();
    return data.detail || `Błąd serwera (${res.status})`;
  } catch {
    return `Błąd serwera (${res.status})`;
  }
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

  let res;
  try {
    res = await fetch(apiUrl(path), {
      ...options,
      headers,
      credentials: "include",
    });
  } catch {
    throw new Error("Brak połączenia z serwerem SchoolMate. Sprawdź, czy backend API jest uruchomiony.");
  }

  if (!res.ok) {
    const msg = await parseError(res);
    const err = new Error(msg);
    err.status = res.status;
    throw err;
  }
  const ctype = res.headers.get("content-type") || "";
  return ctype.includes("application/json") ? res.json() : res.text();
}

export async function streamChat({ question, history, devMode, onStatus }) {
  const headers = new Headers({ "Content-Type": "application/json" });
  const token = getStoredToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);

  let res;
  try {
    res = await fetch(apiUrl("/api/chat/stream"), {
      method: "POST",
      headers,
      credentials: "include",
      body: JSON.stringify({ question, history, dev_mode: Boolean(devMode) }),
    });
  } catch {
    throw new Error("Brak połączenia z serwerem SchoolMate. Sprawdź, czy backend API jest uruchomiony.");
  }

  if (!res.ok) {
    const msg = await parseError(res);
    const err = new Error(msg);
    err.status = res.status;
    throw err;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";
  let finalResult = null;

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
        const err = new Error(parsed.detail || "Błąd generowania odpowiedzi.");
        err.status = parsed.status_code || 500;
        throw err;
      }
    }
  }
  if (!finalResult) {
    throw new Error("Serwer nie zwrócił kompletnej odpowiedzi.");
  }
  return finalResult;
}
