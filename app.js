import { apiFetch, fetchAuthorizedBlob, loadRuntimeConfig, setStoredToken, streamChat } from "./js/api.js";
import { escapeHtml, renderMarkdown } from "./js/markdown.js";

const STARTER_CARDS = [
  { icon: "🎓", title: "Poznaj szkołę", question: "Kto jest patronem IV LO Lotnik?", caption: "Patron i informacje o szkole" },
  { icon: "👥", title: "Dyrekcja szkoły", question: "Kto jest dyrektorem i wicedyrektorami szkoły?", caption: "Osoby, które kierują szkołą" },
  { icon: "📖", title: "Zasady i dokumenty", question: "Podeślij statut szkoły w PDF.", caption: "Statut i szkolne regulaminy" },
  { icon: "💙", title: "Potrzebuję wsparcia", question: "Komu zgłosić wyzwiska w moją stronę?", caption: "Sprawdź, do kogo się zwrócić" },
];

const state = {
  conversations: {},
  activeId: null,
  busy: false,
  devMode: false,
  devAllowed: false,
  authRequired: false,
  user: null,
  suggestions: [],
  autoScrollEnabled: true,
};

const el = (id) => document.getElementById(id);

function uid() {
  return (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(16).slice(2)).replace(/-/g, "");
}

function safeUrl(value) {
  try {
    const u = new URL(String(value || "").trim());
    return u.protocol === "http:" || u.protocol === "https:" ? u.href : null;
  } catch {
    return null;
  }
}

async function loadUserConversations() {
  state.conversations = {};
  state.activeId = null;
  try {
    const data = await apiFetch("/api/conversations");
    const rows = data.conversations || [];
    for (const row of rows) {
      state.conversations[row.id] = {
        title: row.title || "Nowa rozmowa",
        created: row.created || new Date().toISOString().slice(0, 19),
        messages: Array.isArray(row.messages) ? row.messages : [],
      };
    }
  } catch {
    /* fallback to empty local conversation */
  }
  // Po zalogowaniu zawsze zaczynamy od nowej rozmowy, zachowując poprzednie w sidebarze.
  createConversation();
}

async function saveConversation(cid) {
  const chat = state.conversations[cid];
  if (!chat) return;
  const cleanMessages = (chat.messages || []).filter((m) => !m.loading);
  try {
    await apiFetch(`/api/conversations/${encodeURIComponent(cid)}`, {
      method: "PUT",
      body: JSON.stringify({
        title: chat.title,
        created: chat.created,
        messages: cleanMessages,
      }),
    });
  } catch {
    /* ignore transient persistence error */
  }
}

function currentChat() {
  return state.conversations[state.activeId];
}

function createConversation() {
  const cid = uid();
  state.conversations[cid] = {
    title: "Nowa rozmowa",
    created: new Date().toISOString().slice(0, 19),
    messages: [],
  };
  state.activeId = cid;
}

async function deleteCurrentConversation() {
  const cid = state.activeId;
  delete state.conversations[cid];
  try {
    await apiFetch(`/api/conversations/${encodeURIComponent(cid)}`, { method: "DELETE" });
  } catch {
    /* ignore */
  }
  const ids = Object.keys(state.conversations);
  if (ids.length > 0) {
    state.activeId = ids[ids.length - 1];
  } else {
    createConversation();
  }
  renderAll();
}

function exportTranscript() {
  const chat = currentChat();
  const rows = ["# SchoolMate", "", chat.title, ""];
  for (const msg of chat.messages) {
    rows.push("## " + (msg.role === "user" ? "Ty" : "SchoolMate"), "", msg.content, "");
    for (const src of msg.sources || []) {
      rows.push(`- [${src.id || ""}] ${src.label || "Źródło"}`);
      const u = safeUrl(src.url);
      if (u) rows.push(`  ${u}`);
    }
    rows.push("");
  }
  const blob = new Blob([rows.join("\n")], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "SchoolMate-rozmowa.md";
  a.click();
  URL.revokeObjectURL(url);
}

function sessionUsage() {
  const res = { questions: 0, requests: 0, input_tokens: 0, output_tokens: 0 };
  for (const chat of Object.values(state.conversations)) {
    for (const msg of chat.messages) {
      if (msg.role !== "assistant" || msg.error) continue;
      res.questions += 1;
      const u = msg.debug?.api_usage || {};
      res.requests += Number(u.requests || 0);
      res.input_tokens += Number(u.input_tokens || 0);
      res.output_tokens += Number(u.output_tokens || 0);
    }
  }
  return res;
}

async function refreshDevConfig() {
  if (!state.devMode || !state.devAllowed) return;
  try {
    const cfg = await apiFetch("/api/config/public");
    el("dev-config-json").textContent = JSON.stringify({
      ...cfg,
      session_usage: sessionUsage(),
    }, null, 2);
  } catch {
    el("dev-config-json").textContent = JSON.stringify({ session_usage: sessionUsage() }, null, 2);
  }
}

function renderSidebar() {
  const ids = Object.keys(state.conversations).reverse();
  const searchInput = el("conv-search");
  searchInput.hidden = ids.length <= 5;
  const q = searchInput.value.trim().toLowerCase();

  const list = el("conv-list");
  list.innerHTML = "";
  for (const cid of ids) {
    const chat = state.conversations[cid];
    if (q && !chat.title.toLowerCase().includes(q)) continue;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `sm-btn sm-btn-ghost${cid === state.activeId ? " active" : ""}`;
    btn.innerHTML = `<span class="sm-btn-icon">💬</span><span class="sm-btn-text">${escapeHtml(chat.title)}</span>`;
    btn.disabled = state.busy;
    btn.addEventListener("click", () => {
      state.activeId = cid;
      closeMobileSidebar();
      renderAll();
    });
    list.appendChild(btn);
  }

  const chat = currentChat();
  el("conv-actions").hidden = chat.messages.length === 0;
  el("new-chat-btn").disabled = state.busy;
  el("dev-toggle-wrap").hidden = false;
  el("dev-mode-toggle").checked = state.devMode;
  el("dev-mode-toggle").disabled = state.busy;
  el("dev-sidebar-panel").hidden = !(state.devMode && state.devAllowed);
  el("dev-badge").hidden = !(state.devMode && state.devAllowed);

  if (state.user) {
    el("user-footer").hidden = false;
    el("user-info").textContent = `Zalogowano: ${state.user.username} (${state.user.role})`;
    el("admin-link").hidden = !["admin", "sudoadmin"].includes(state.user.role);
  } else {
    el("user-footer").hidden = true;
  }

  if (state.devMode && state.devAllowed) {
    refreshDevConfig();
  }
}

function renderStarters() {
  const wrap = el("starter-cards");
  wrap.innerHTML = "";
  for (const card of STARTER_CARDS) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "sm-suggestion-card";
    btn.disabled = state.busy;
    btn.innerHTML = `
      <div class="sm-suggestion-title"><span class="icon">${card.icon}</span><span>${escapeHtml(card.title)}</span></div>
      <div class="sm-suggestion-caption">${escapeHtml(card.caption)}</div>
    `;
    btn.addEventListener("click", () => sendQuestion(card.question));
    wrap.appendChild(btn);
  }
}

function renderSuggestions() {
  const wrap = el("popular-wrap");
  const grid = el("popular-grid");
  if (!state.suggestions.length) {
    wrap.hidden = true;
    return;
  }
  wrap.hidden = false;
  grid.innerHTML = "";
  for (const item of state.suggestions) {
    const col = document.createElement("div");
    col.className = "sm-popular-item";
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "sm-btn sm-popular-btn";
    btn.disabled = state.busy;
    btn.innerHTML = `<span class="sm-btn-icon">${item.source === "fast_path" ? "⚡" : "📈"}</span><span class="sm-btn-text">${escapeHtml(item.question)}</span>`;
    btn.addEventListener("click", () => sendQuestion(item.question));

    const cap = document.createElement("div");
    cap.className = "sm-caption";
    cap.textContent = item.source === "popular" && item.count > 0
      ? `Zadano ${item.count}×`
      : "Polecane (szybka ścieżka)";

    col.append(btn, cap);
    grid.appendChild(col);
  }
}

function buildDebugExpander(debug) {
  const details = document.createElement("details");
  details.className = "sm-expander";
  const summary = document.createElement("summary");
  summary.textContent = "Dev Mode · diagnostyka odpowiedzi";
  details.appendChild(summary);

  const body = document.createElement("div");
  body.className = "sm-expander-body";

  const tabs = document.createElement("div");
  tabs.className = "sm-tabs";
  const panes = {};
  const tabDefs = [
    ["overview", "Przebieg"],
    ["retrieval", "Wyszukiwanie"],
    ["raw", "Pełny JSON"],
  ];

  const paneContainer = document.createElement("div");
  tabDefs.forEach(([key, label], idx) => {
    const tbtn = document.createElement("button");
    tbtn.type = "button";
    tbtn.className = `sm-tab${idx === 0 ? " active" : ""}`;
    tbtn.textContent = label;
    const pane = document.createElement("div");
    pane.hidden = idx !== 0;
    panes[key] = pane;
    tbtn.addEventListener("click", () => {
      tabs.querySelectorAll(".sm-tab").forEach((b) => b.classList.remove("active"));
      tbtn.classList.add("active");
      Object.values(panes).forEach((p) => { p.hidden = true; });
      pane.hidden = false;
    });
    tabs.appendChild(tbtn);
    paneContainer.appendChild(pane);
  });

  const timings = debug.timings || {};
  const usage = debug.api_usage || {};
  const totalSec = typeof timings.total_seconds === "number" ? `${timings.total_seconds.toFixed(2)} s` : "—";
  panes.overview.innerHTML = `
    <div class="sm-grid-3" style="margin-bottom:0.75rem;">
      <div class="sm-card"><div class="sm-caption">Czas odpowiedzi</div><strong>${totalSec}</strong></div>
      <div class="sm-card"><div class="sm-caption">Wywołania modelu</div><strong>${usage.requests ?? "—"}</strong></div>
      <div class="sm-card"><div class="sm-caption">Tokeny wyjściowe</div><strong>${usage.output_tokens ?? "—"}</strong></div>
    </div>
    ${debug.fast_path ? `<div class="sm-alert sm-alert-ok">Ścieżka: ${escapeHtml(debug.fast_path)}</div>` : ""}
    <p class="sm-caption">Wystarczające źródła: <b>${String(debug.retrieval_sufficient ?? "—")}</b> · Najwyższa trafność: <b>${String(debug.best_relevance ?? "—")}</b></p>
  `;
  if (debug.query_plan) {
    panes.overview.innerHTML += `<pre style="white-space:pre-wrap; font-size:0.75rem;">${escapeHtml(JSON.stringify(debug.query_plan, null, 2))}</pre>`;
  }

  const ranked = debug.stages?.reranked || [];
  if (ranked.length) {
    const rows = ranked.map((r, i) => `
      <tr>
        <td>${i + 1}</td>
        <td>${escapeHtml(r.title || r.source || "")}</td>
        <td>${r.reranker_score ?? "—"}</td>
        <td>${r.rrf_score ?? "—"}</td>
        <td>${r.authority_score ?? "—"}</td>
        <td>${r.final_score ?? "—"}</td>
      </tr>
    `).join("");
    panes.retrieval.innerHTML = `
      <div class="sm-table-wrap">
        <table class="sm-table">
          <thead><tr><th>#</th><th>Źródło</th><th>Rerank</th><th>RRF</th><th>Autorytet</th><th>Final</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    `;
  } else {
    panes.retrieval.innerHTML = `<p class="sm-caption">Ta odpowiedź nie zawiera rankingu źródeł.</p>`;
  }

  const dlBtn = document.createElement("button");
  dlBtn.type = "button";
  dlBtn.className = "sm-btn";
  dlBtn.textContent = "⬇ Pobierz diagnostykę JSON";
  dlBtn.addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(debug, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "SchoolMate-debug.json";
    a.click();
    URL.revokeObjectURL(url);
  });
  const pre = document.createElement("pre");
  pre.style.cssText = "white-space:pre-wrap; font-size:0.75rem; max-height:320px; overflow:auto;";
  pre.textContent = JSON.stringify(debug, null, 2);
  panes.raw.append(dlBtn, pre);

  body.append(tabs, paneContainer);
  details.appendChild(body);
  return details;
}

function buildFeedbackBox(msg, index, chat) {
  const box = document.createElement("div");
  box.className = "sm-feedback-box";
  if (msg.feedbackSaved) {
    box.innerHTML = `<div class="sm-alert sm-alert-ok">Feedback został już zapisany.</div>`;
    return box;
  }

  box.innerHTML = `<div class="sm-caption">Ocena beta-testera</div>`;
  const radios = document.createElement("div");
  radios.className = "sm-feedback-radios";

  let selectedScore = null;
  const commentWrap = document.createElement("div");
  commentWrap.hidden = true;
  const commentLabel = document.createElement("div");
  commentLabel.className = "sm-caption";
  const textarea = document.createElement("textarea");
  textarea.className = "sm-textarea";
  textarea.rows = 3;
  const errBox = document.createElement("div");
  errBox.className = "sm-alert sm-alert-err";
  errBox.hidden = true;
  const submitBtn = document.createElement("button");
  submitBtn.type = "button";
  submitBtn.className = "sm-btn sm-btn-primary";
  submitBtn.style.marginTop = "0.5rem";
  submitBtn.textContent = "Zapisz feedback";

  const options = [
    [2, "✅ Poprawna"],
    [1, "⚠️ Niepełna"],
    [0, "❌ Błędna"],
  ];

  for (const [score, label] of options) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "sm-btn";
    b.textContent = label;
    b.addEventListener("click", () => {
      selectedScore = score;
      radios.querySelectorAll("button").forEach((x) => x.classList.remove("sm-btn-primary"));
      b.classList.add("sm-btn-primary");
      if (score < 2) {
        commentLabel.textContent = score === 1 ? "Czego zabrakło?" : "Dlaczego odpowiedź jest błędna?";
        commentWrap.hidden = false;
      } else {
        commentWrap.hidden = true;
      }
    });
    radios.appendChild(b);
  }

  submitBtn.addEventListener("click", async () => {
    errBox.hidden = true;
    const comment = textarea.value.trim();
    if (!comment) {
      errBox.textContent = "Dodaj komentarz przed zapisaniem.";
      errBox.hidden = false;
      return;
    }
    const prevUser = index > 0 && chat.messages[index - 1]?.role === "user"
      ? chat.messages[index - 1].content
      : "";
    submitBtn.disabled = true;
    try {
      await apiFetch("/api/feedback", {
        method: "POST",
        body: JSON.stringify({
          score: selectedScore,
          feedback: comment,
          question: prevUser,
          answer: msg.content || "",
          conversation_title: chat.title,
          sources: msg.sources || [],
          attachments: msg.attachments || [],
          debug: msg.debug || {},
        }),
      });
      msg.feedbackSaved = true;
      await saveConversation(state.activeId);
      renderMessages();
    } catch (err) {
      errBox.textContent = err.message;
      errBox.hidden = false;
      submitBtn.disabled = false;
    }
  });

  commentWrap.append(commentLabel, textarea, errBox, submitBtn);
  box.append(radios, commentWrap);
  return box;
}

function renderMessages() {
  const chat = currentChat();
  const hasMsgs = chat.messages.length > 0;
  el("welcome-view").hidden = hasMsgs;
  el("chat-view").hidden = !hasMsgs;
  if (!hasMsgs) return;

  el("conv-title").textContent = chat.title;
  const list = el("messages-list");
  list.innerHTML = "";

  chat.messages.forEach((msg, index) => {
    const card = document.createElement("article");
    card.className = `sm-msg ${msg.role}`;

    const isUser = msg.role === "user";
    card.innerHTML = `
      <div class="sm-msg-header">
        <div class="sm-avatar">${isUser ? "👤" : "✦"}</div>
        <div class="sm-msg-label">${isUser ? "TY" : "SCHOOLMATE"}</div>
      </div>
    `;

    if (msg.loading) {
      const statusEl = document.createElement("div");
      statusEl.className = "sm-caption";
      statusEl.innerHTML = `<span class="sm-pulse"></span> ${escapeHtml(msg.loadingText || "Szukam odpowiedzi w materiałach szkoły…")}`;
      card.appendChild(statusEl);
      list.appendChild(card);
      return;
    }

    if (msg.error) {
      const errDiv = document.createElement("div");
      errDiv.className = "sm-alert sm-alert-err";
      errDiv.textContent = msg.content;
      card.appendChild(errDiv);

      if (index === chat.messages.length - 1) {
        const retryBtn = document.createElement("button");
        retryBtn.type = "button";
        retryBtn.className = "sm-btn";
        retryBtn.textContent = "↻ Spróbuj ponownie";
        retryBtn.disabled = state.busy;
        retryBtn.addEventListener("click", () => sendQuestion(msg.question, { retry: true }));
        card.appendChild(retryBtn);
      }

      if (state.devMode && state.devAllowed && msg.errorDetail) {
        const det = document.createElement("details");
        det.className = "sm-expander";
        det.innerHTML = `
          <summary>Szczegóły błędu</summary>
          <div class="sm-expander-body">
            <pre style="white-space:pre-wrap; font-size:0.78rem;">${escapeHtml(msg.errorDetail)}</pre>
            <p class="sm-caption">Sprawdź indeks danych, backend API oraz działanie serwera LM Studio.</p>
          </div>
        `;
        card.appendChild(det);
      }
      list.appendChild(card);
      return;
    }

    const body = document.createElement("div");
    body.className = "sm-msg-body";
    body.innerHTML = renderMarkdown(msg.content);
    card.appendChild(body);

    if (!isUser) {
      const sources = msg.sources || [];
      if (sources.length) {
        const det = document.createElement("details");
        det.className = "sm-expander";
        const sum = document.createElement("summary");
        sum.textContent = `📚 Źródła odpowiedzi · ${sources.length}`;
        const sbody = document.createElement("div");
        sbody.className = "sm-expander-body";

        sources.forEach((src) => {
          const item = document.createElement("div");
          item.className = "sm-source-item";
          const title = document.createElement("div");
          title.textContent = `[${src.id || "?"}] ${src.label || src.title || "Materiał szkolny"}`;
          item.appendChild(title);

          const url = safeUrl(src.url);
          if (url) {
            const link = document.createElement("a");
            link.className = "sm-btn";
            link.style.marginTop = "0.4rem";
            link.href = url;
            link.target = "_blank";
            link.rel = "noopener noreferrer";
            link.textContent = "Otwórz źródło ↗";
            item.appendChild(link);
          }

          if (src.text) {
            const prev = document.createElement("div");
            prev.className = "sm-source-preview";
            prev.textContent = src.text.length > 900 ? `${src.text.slice(0, 900)}…` : src.text;
            item.appendChild(prev);
          }

          if (state.devMode && state.devAllowed) {
            const cap = document.createElement("div");
            cap.className = "sm-caption";
            cap.textContent = `Rerank: ${src.reranker_score ?? "—"} · Autorytet: ${src.authority_score ?? "—"} · Final: ${src.final_score ?? "—"}`;
            item.appendChild(cap);
          }
          sbody.appendChild(item);
        });
        det.append(sum, sbody);
        card.appendChild(det);
      }

      const attachments = msg.attachments || [];
      if (attachments.length) {
        const awrap = document.createElement("div");
        awrap.className = "sm-attachments";
        attachments.forEach((att) => {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "sm-btn";
          btn.innerHTML = `<span class="sm-btn-icon">⬇</span><span class="sm-btn-text">Pobierz: ${escapeHtml(att.label || att.name || "PDF")}</span>`;
          btn.addEventListener("click", async () => {
            btn.disabled = true;
            try {
              const blob = await fetchAuthorizedBlob(att.download_url || "");
              const objUrl = URL.createObjectURL(blob);
              const link = document.createElement("a");
              link.href = objUrl;
              link.download = att.name || "dokument.pdf";
              document.body.appendChild(link);
              link.click();
              link.remove();
              setTimeout(() => URL.revokeObjectURL(objUrl), 60000);
            } catch (err) {
              if (err.isServiceUnavailable) {
                showServiceUnavailableView();
              } else {
                alert(err.message || "Nie udało się pobrać załącznika.");
              }
            } finally {
              btn.disabled = false;
            }
          });
          awrap.appendChild(btn);
        });
        card.appendChild(awrap);
      }

      if (state.devMode && state.devAllowed && msg.debug) {
        card.appendChild(buildDebugExpander(msg.debug));
      }
      if (state.devMode && state.devAllowed) {
        card.appendChild(buildFeedbackBox(msg, index, chat));
      }
    }

    list.appendChild(card);
  });

  if (state.autoScrollEnabled) {
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "smooth" });
  }
}

function renderAll() {
  renderSidebar();
  renderStarters();
  renderSuggestions();
  renderMessages();
  el("question-input").disabled = state.busy;
  el("send-btn").disabled = state.busy;
}

async function sendQuestion(rawQuestion, { retry = false } = {}) {
  const question = String(rawQuestion || "").trim();
  if (!question || state.busy) return;

  const chat = currentChat();
  let historyMessages;
  if (retry) {
    if (!chat.messages.length || !chat.messages[chat.messages.length - 1].error) return;
    chat.messages.pop();
    historyMessages = chat.messages.slice(0, -1);
  } else {
    historyMessages = chat.messages.slice();
    chat.messages.push({ role: "user", content: question });
    if (chat.title === "Nowa rozmowa") {
      chat.title = question.length > 48 ? `${question.slice(0, 48)}…` : question;
    }
  }

  const history = historyMessages
    .filter((m) => !m.error && !m.loading)
    .map((m) => ({ role: m.role, content: m.content }));

  const loadingMsg = { role: "assistant", loading: true, loadingText: "Szukam odpowiedzi w materiałach szkoły…" };
  chat.messages.push(loadingMsg);

  state.busy = true;
  state.autoScrollEnabled = true;
  renderAll();

  try {
    const res = await streamChat({
      question,
      history,
      devMode: state.devMode,
      onStatus: (s) => {
        if (s && s.stage === "queued") {
          loadingMsg.loadingText = s.message || "Serwer jest chwilowo obciążony — trwa oczekiwanie na wolne zasoby…";
        } else {
          loadingMsg.loadingText = (s && s.message) || "Przetwarzam…";
        }
        renderMessages();
      },
    });
    chat.messages[chat.messages.length - 1] = {
      role: "assistant",
      content: res.answer || "",
      sources: res.sources || [],
      attachments: res.attachments || [],
      debug: res.debug || null,
    };
    await saveConversation(state.activeId);
    loadSuggestions();
  } catch (err) {
    chat.messages[chat.messages.length - 1] = {
      role: "assistant",
      error: true,
      question,
      content: "Nie udało się teraz uzyskać odpowiedzi. Twoje pytanie zostało zachowane — spróbuj ponownie za chwilę.",
      errorDetail: err.message,
    };
    await saveConversation(state.activeId);
  } finally {
    state.busy = false;
    renderAll();
    el("question-input").focus();
  }
}

async function loadSuggestions() {
  try {
    const data = await apiFetch("/api/suggestions");
    state.suggestions = data.suggestions || [];
    renderSuggestions();
  } catch {
    /* optional */
  }
}

function closeMobileSidebar() {
  el("sidebar").classList.remove("open");
  el("backdrop").classList.remove("open");
}

async function bootstrap() {
  createConversation();

  window.addEventListener("scroll", () => {
    const nearBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 120;
    state.autoScrollEnabled = nearBottom;
  }, { passive: true });

  el("mobile-menu-btn").addEventListener("click", () => {
    el("sidebar").classList.toggle("open");
    el("backdrop").classList.toggle("open");
  });
  el("backdrop").addEventListener("click", closeMobileSidebar);

  el("new-chat-btn").addEventListener("click", () => {
    createConversation();
    closeMobileSidebar();
    renderAll();
  });
  el("conv-search").addEventListener("input", renderSidebar);
  el("export-chat-btn").addEventListener("click", exportTranscript);
  el("delete-chat-btn").addEventListener("click", deleteCurrentConversation);

  el("dev-mode-toggle").addEventListener("change", (e) => {
    const wantOn = e.target.checked;
    if (!wantOn) {
      state.devMode = false;
      renderAll();
      return;
    }
    if (state.devAllowed || ["admin", "sudoadmin"].includes(state.user?.role)) {
      state.devMode = true;
      renderAll();
      return;
    }
    // Zwykły użytkownik musi podać hasło Dev Mode z .env
    e.target.checked = false;
    el("dev-unlock-pass").value = "";
    el("dev-unlock-error").hidden = true;
    el("dev-modal").hidden = false;
    el("dev-unlock-pass").focus();
  });

  el("dev-unlock-cancel").addEventListener("click", () => {
    el("dev-modal").hidden = true;
  });

  el("dev-unlock-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    el("dev-unlock-error").hidden = true;
    try {
      const res = await apiFetch("/api/dev-mode/unlock", {
        method: "POST",
        body: JSON.stringify({ password: el("dev-unlock-pass").value }),
      });
      if (res.token) setStoredToken(res.token);
      state.devAllowed = true;
      state.devMode = true;
      el("dev-modal").hidden = true;
      renderAll();
    } catch (err) {
      el("dev-unlock-error").textContent = err.message;
      el("dev-unlock-error").hidden = false;
    }
  });

  el("chat-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const input = el("question-input");
    const q = input.value;
    if (!q.trim() || state.busy) return;
    input.value = "";
    input.style.height = "auto";
    sendQuestion(q);
  });

  el("question-input").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      el("chat-form").requestSubmit();
    }
  });
  el("question-input").addEventListener("input", (e) => {
    e.target.style.height = "auto";
    e.target.style.height = `${Math.min(150, e.target.scrollHeight)}px`;
  });

  el("login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    el("login-error").hidden = true;
    try {
      const data = await apiFetch("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({
          username: el("login-username").value,
          password: el("login-password").value,
        }),
      });
      if (data.token) setStoredToken(data.token);
      await initSession();
    } catch (err) {
      el("login-error").textContent = err.message;
      el("login-error").hidden = false;
    }
  });

  el("logout-btn").addEventListener("click", async () => {
    try { await apiFetch("/api/auth/logout", { method: "POST" }); } catch { /* ignore */ }
    setStoredToken("");
    state.user = null;
    state.devMode = false;
    state.devAllowed = false;
    createConversation();
    await initSession();
  });

  el("retry-connect-btn").addEventListener("click", () => {
    clearRetryTimers();
    unavailableBackoffSec = 3;
    initSession();
  });

  window.addEventListener("schoolmate:unauthorized", () => {
    clearRetryTimers();
    state.user = null;
    state.devMode = false;
    state.devAllowed = false;
    el("service-unavailable-view").hidden = true;
    el("app-view").hidden = true;
    el("login-view").hidden = false;
    el("login-error").textContent = "Sesja wygasła. Zaloguj się ponownie.";
    el("login-error").hidden = false;
  });

  await initSession();
}

let retryTimer = null;
let countdownTimer = null;
let unavailableBackoffSec = 3;

function clearRetryTimers() {
  if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
  if (countdownTimer) { clearInterval(countdownTimer); countdownTimer = null; }
}

function showServiceUnavailableView() {
  el("login-view").hidden = true;
  el("app-view").hidden = true;
  el("service-unavailable-view").hidden = false;

  clearRetryTimers();
  let remaining = unavailableBackoffSec;
  const statusEl = el("unavailable-retry-status");
  const updateLabel = () => {
    statusEl.textContent = remaining > 0
      ? `Automatyczna próba ponownego połączenia za ${remaining} s…`
      : "Łączenie z usługą SchoolMate…";
  };
  updateLabel();
  countdownTimer = setInterval(() => {
    remaining = Math.max(0, remaining - 1);
    updateLabel();
  }, 1000);

  retryTimer = setTimeout(() => {
    clearRetryTimers();
    unavailableBackoffSec = Math.min(30, unavailableBackoffSec * 2);
    initSession();
  }, unavailableBackoffSec * 1000);
}

async function initSession() {
  clearRetryTimers();
  try {
    await loadRuntimeConfig();
    const h = await apiFetch("/api/health");
    if (!h || !h.ok) {
      showServiceUnavailableView();
      return;
    }
    unavailableBackoffSec = 3;
    el("service-unavailable-view").hidden = true;
    state.authRequired = Boolean(h.auth_required);
    state.devAllowed = Boolean(h.dev_mode_allowed);
    state.user = h.session || null;

    if (state.authRequired && !state.user) {
      el("login-view").hidden = false;
      el("app-view").hidden = true;
      return;
    }
    el("login-view").hidden = true;
    el("app-view").hidden = false;
    await Promise.all([loadUserConversations(), loadSuggestions()]);
    renderAll();
  } catch (err) {
    if (err && err.isUnauthorized) {
      el("service-unavailable-view").hidden = true;
      el("app-view").hidden = true;
      el("login-view").hidden = false;
      return;
    }
    showServiceUnavailableView();
  }
}

bootstrap();
