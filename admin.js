import { apiFetch, loadRuntimeConfig, setStoredToken } from "./js/api.js";
import { escapeHtml } from "./js/markdown.js";

const el = (id) => document.getElementById(id);

const state = {
  activeTab: "upload",
  role: "admin",
  uploadMode: "file",
  selectedFiles: [],
  selectedDocId: null,
  confirmDeleteId: null,
  resolvingQid: null,
  refreshTimer: null,
};

function toast(msg, kind = "ok") {
  const box = el("adm-toast");
  box.className = `sm-alert ${kind === "err" ? "sm-alert-err" : "sm-alert-ok"}`;
  box.textContent = msg;
  box.hidden = false;
  setTimeout(() => { box.hidden = true; }, 4500);
}

function pill(label, kind) {
  const cls = {
    indexed: "sm-pill-ok",
    active: "sm-pill-ok",
    queued: "sm-pill-warn",
    processing: "sm-pill-warn",
    error: "sm-pill-err",
    inactive: "sm-pill-muted",
  }[kind] || "sm-pill-muted";
  return `<span class="sm-pill ${cls}">${escapeHtml(label)}</span>`;
}

function collectMetadata(overrideTitle = null) {
  const custom = el("up-cat-custom").value.trim();
  const cat = custom || el("up-cat").value || "komunikaty";
  const title = (overrideTitle ?? el("up-title").value).trim() || null;
  return {
    category: cat,
    title,
    description: el("up-desc").value.trim() || null,
    active: el("up-active").checked,
    priority: Number(el("up-prio").value || 1.0),
    valid_from: el("up-valid-from").value || null,
    valid_to: el("up-valid-to").value || null,
  };
}

async function loadSummary() {
  const s = await apiFetch("/api/admin/summary");
  el("adm-school-label").textContent = `SZKOŁA · ${String(s.school_id || "lotnik").toUpperCase()}`;
  el("adm-ctx-badge").textContent = String(s.school_id || "lotnik").toUpperCase();
  el("adm-index-stats").textContent = `${s.documents} dokumentów · ${s.chunks} chunków`;
  el("adm-active-jobs").textContent = String(s.active_jobs ?? 0);
  el("adm-error-jobs").textContent = String(s.error_jobs ?? 0);
  el("adm-last-saved").textContent = s.created_at ? `Ostatni zapis: ${s.created_at}` : "";
  el("adm-model-name").textContent = `Model: ${s.embedding_model || ""}`;

  clearTimeout(state.refreshTimer);
  if (el("adm-auto-refresh").checked && Number(s.active_jobs) > 0) {
    state.refreshTimer = setTimeout(() => {
      refreshAllData();
    }, 2000);
  }
}

async function loadSources() {
  const params = new URLSearchParams({
    search: el("mg-search").value.trim(),
    category: el("mg-cat").value || "all",
    status_filter: el("mg-status").value || "all",
  });
  const data = await apiFetch(`/api/admin/sources?${params.toString()}`);

  const catSel = el("mg-cat");
  const curCat = catSel.value || "all";
  catSel.innerHTML = `<option value="all">Wszystkie kategorie</option>` +
    (data.categories || []).map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join("");
  if ([...catSel.options].some((o) => o.value === curCat)) catSel.value = curCat;

  const rows = data.sources || [];
  el("mg-count").textContent = `Wyświetlono ${rows.length} z ${data.total} źródeł.`;
  const list = el("mg-list");
  list.innerHTML = "";

  if (!rows.length) {
    list.innerHTML = `<div class="sm-alert sm-alert-warn">Brak źródeł spełniających wybrane kryteria.</div>`;
    return;
  }

  for (const row of rows) {
    const docId = row.document_id;
    const card = document.createElement("div");
    card.className = "sm-card";
    const validity = (row.valid_from || row.valid_to)
      ? ` · Ważność: ${row.valid_from || "—"} → ${row.valid_to || "—"}`
      : "";

    card.innerHTML = `
      <h4 style="margin:0 0 0.35rem;">${escapeHtml(row.title)} ${pill(row.status, row.status)} ${pill(row.job_status, row.job_status)}</h4>
      <div class="sm-caption">ID: <code>${escapeHtml(docId)}</code> · Kategoria: <b>${escapeHtml(row.category)}</b> · Plik: <code>${escapeHtml(row.source)}</code> · Chunki: <b>${row.chunks}</b>${escapeHtml(validity)}</div>
      ${row.error ? `<div class="sm-alert sm-alert-err">Błąd indeksowania: ${escapeHtml(row.error)}</div>` : ""}
    `;

    const actions = document.createElement("div");
    actions.className = "sm-grid-4";
    actions.style.marginTop = "0.7rem";

    const btnToggle = document.createElement("button");
    btnToggle.type = "button";
    btnToggle.className = "sm-btn";
    btnToggle.textContent = row.status === "active" ? "Dezaktywuj" : "Aktywuj";
    btnToggle.addEventListener("click", async () => {
      await apiFetch(`/api/admin/sources/${docId}/active`, {
        method: "PATCH",
        body: JSON.stringify({ active: row.status !== "active" }),
      });
      await refreshAllData();
    });

    const btnReindex = document.createElement("button");
    btnReindex.type = "button";
    btnReindex.className = "sm-btn";
    btnReindex.textContent = "Reindeksuj";
    btnReindex.addEventListener("click", async () => {
      await apiFetch(`/api/admin/sources/${docId}/reindex`, { method: "POST" });
      toast(`Dodano "${row.title}" do kolejki reindeksacji.`);
      await refreshAllData();
    });

    const btnDetail = document.createElement("button");
    btnDetail.type = "button";
    btnDetail.className = "sm-btn";
    btnDetail.textContent = "Szczegóły i chunki";
    btnDetail.addEventListener("click", async () => {
      state.selectedDocId = docId;
      await loadSourceDetail(docId);
    });

    const btnDel = document.createElement("button");
    btnDel.type = "button";
    btnDel.className = "sm-btn";
    btnDel.textContent = "Usuń";
    btnDel.addEventListener("click", () => {
      if (state.role !== "sudoadmin") {
        const msg = "Brak uprawnień: usuwanie źródeł jest dostępne wyłącznie dla sudoadmina.";
        toast(msg, "err");
        window.alert(msg);
        return;
      }
      state.confirmDeleteId = docId;
      loadSources();
    });

    actions.append(btnToggle, btnReindex, btnDetail, btnDel);
    card.appendChild(actions);

    if (state.confirmDeleteId === docId) {
      const confirmBox = document.createElement("div");
      confirmBox.className = "sm-alert sm-alert-warn";
      confirmBox.innerHTML = `<p style="margin:0 0 0.5rem;">Czy na pewno usunąć źródło <b>${escapeHtml(row.title)}</b> oraz jego chunki z FAISS/BM25?</p>`;
      const cGrid = document.createElement("div");
      cGrid.className = "sm-grid-2";

      const yes = document.createElement("button");
      yes.type = "button";
      yes.className = "sm-btn sm-btn-primary";
      yes.textContent = "Tak, usuń trwale";
      yes.addEventListener("click", async () => {
        try {
          await apiFetch(`/api/admin/sources/${docId}`, { method: "DELETE" });
          state.confirmDeleteId = null;
          if (state.selectedDocId === docId) {
            state.selectedDocId = null;
            el("mg-detail-wrap").hidden = true;
          }
          toast("Źródło i jego chunki zostały usunięte.");
          await refreshAllData();
        } catch (err) {
          toast(err.message, "err");
        }
      });

      const no = document.createElement("button");
      no.type = "button";
      no.className = "sm-btn";
      no.textContent = "Anuluj";
      no.addEventListener("click", () => {
        state.confirmDeleteId = null;
        loadSources();
      });

      cGrid.append(yes, no);
      confirmBox.appendChild(cGrid);
      card.appendChild(confirmBox);
    }

    list.appendChild(card);
  }
}

async function loadSourceDetail(docId) {
  const detail = await apiFetch(`/api/admin/sources/${docId}`);
  el("mg-detail-wrap").hidden = false;
  el("mg-detail-title").textContent = `Szczegóły źródła: ${detail.title}`;
  const { chunk_items: chunks = [], ...metaOnly } = detail;
  el("mg-detail-meta").textContent = JSON.stringify(metaOnly, null, 2);

  const wrap = el("mg-detail-chunks");
  wrap.innerHTML = `<p><b>Wygenerowane chunki (${chunks.length}):</b></p>`;
  chunks.forEach((ch) => {
    const det = document.createElement("details");
    det.className = "sm-expander";
    det.innerHTML = `
      <summary>#${ch.order ?? "?"} · str. ${ch.page ?? "—"} · sekcja: ${escapeHtml(ch.section || "—")}</summary>
      <div class="sm-expander-body"><pre style="white-space:pre-wrap; margin:0; font-family:inherit;">${escapeHtml(ch.text || "")}</pre></div>
    `;
    wrap.appendChild(det);
  });
}

async function loadQuestions() {
  const [topData, unansData] = await Promise.all([
    apiFetch("/api/admin/questions/top?limit=15"),
    apiFetch(`/api/admin/questions/unanswered?include_resolved=${el("q-show-resolved").checked}`),
  ]);

  const top = topData.questions || [];
  const topWrap = el("q-top-wrap");
  if (!top.length) {
    topWrap.innerHTML = `<div class="sm-caption">Brak zarejestrowanych pytań w bazie statystyk.</div>`;
  } else {
    topWrap.innerHTML = `
      <div class="sm-table-wrap">
        <table class="sm-table">
          <thead><tr><th>Pytanie</th><th>Liczba</th><th>Odp.</th><th>Brak</th><th>Status</th><th>Akcja</th></tr></thead>
          <tbody>
            ${top.map((r) => `
              <tr>
                <td>${escapeHtml(r.question)}</td>
                <td><b>${r.count}</b></td>
                <td>${r.answered_count}</td>
                <td>${r.no_info_count}</td>
                <td>${escapeHtml(r.last_status || "—")}</td>
                <td>
                  <button class="sm-btn sm-btn-sm q-del-stat" data-qid="${r.id}" type="button" title="Usuń licznik tego pytania">
                    <span class="sm-btn-icon">🗑</span><span class="sm-btn-text">Usuń</span>
                  </button>
                </td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>
    `;
    topWrap.querySelectorAll(".q-del-stat").forEach((btn) => {
      btn.addEventListener("click", async () => {
        await apiFetch(`/api/admin/questions/top/${btn.dataset.qid}`, { method: "DELETE" });
        toast("Usunięto licznik wybranego pytania.");
        await loadQuestions();
      });
    });
  }

  const unans = unansData.questions || [];
  const uWrap = el("q-unanswered-wrap");
  uWrap.innerHTML = "";
  if (!unans.length) {
    uWrap.innerHTML = `<div class="sm-alert sm-alert-ok">Brak oczekujących pytań bez odpowiedzi.</div>`;
    return;
  }

  for (const row of unans) {
    const qid = row.id;
    let badge;
    if (row.linked_document_id) badge = pill(`Powiązane: ${row.linked_source}`, "indexed");
    else if (row.ignored) badge = pill("Zignorowane", "inactive");
    else badge = pill("Wymaga źródła", "error");

    const card = document.createElement("div");
    card.className = "sm-card";
    card.innerHTML = `
      <h4 style="margin:0 0 0.35rem;">${escapeHtml(row.question)} ${badge}</h4>
      <div class="sm-caption">Zadano: <b>${row.count}×</b> · Ostatnio: ${escapeHtml(row.last_asked_at)}</div>
    `;

    if (!row.linked_document_id && !row.ignored) {
      const btns = document.createElement("div");
      btns.className = "sm-grid-2";
      btns.style.marginTop = "0.65rem";

      const ign = document.createElement("button");
      ign.type = "button";
      ign.className = "sm-btn";
      ign.textContent = "Ignoruj";
      ign.addEventListener("click", async () => {
        await apiFetch(`/api/admin/questions/unanswered/${qid}/ignore`, { method: "POST" });
        if (state.resolvingQid === qid) state.resolvingQid = null;
        await loadQuestions();
      });

      const addBtn = document.createElement("button");
      addBtn.type = "button";
      addBtn.className = "sm-btn sm-btn-primary";
      addBtn.textContent = "Dodaj źródło";
      addBtn.addEventListener("click", () => {
        state.resolvingQid = state.resolvingQid === qid ? null : qid;
        loadQuestions();
      });

      btns.append(ign, addBtn);
      card.appendChild(btns);
    }

    if (state.resolvingQid === qid) {
      const box = document.createElement("div");
      box.className = "sm-card";
      box.style.marginTop = "0.75rem";
      box.innerHTML = `
        <p class="sm-caption">Dodaj źródło dla: <b>${escapeHtml(row.question)}</b></p>
        <div class="sm-grid-2" style="margin-bottom:0.5rem;">
          <input class="sm-input q-cat" value="komunikaty" placeholder="Kategoria">
          <input class="sm-input q-title" value="${escapeHtml(row.question.slice(0, 80))}" placeholder="Tytuł źródła">
        </div>
        <select class="sm-select q-mode" style="margin-bottom:0.5rem;">
          <option value="text">Tekst / Notatka</option>
          <option value="file">Plik z dysku</option>
          <option value="url">Adres URL</option>
        </select>
        <textarea class="sm-textarea q-text" rows="4" placeholder="Treść odpowiedzi / notatki…"></textarea>
        <input class="sm-input q-file" type="file" hidden style="margin-bottom:0.5rem;">
        <input class="sm-input q-url" placeholder="https://lo4.zgora.pl/..." hidden style="margin-bottom:0.5rem;">
        <div class="sm-alert sm-alert-err q-err" hidden></div>
        <div class="sm-grid-2" style="margin-top:0.5rem;">
          <button class="sm-btn sm-btn-primary q-submit" type="button">Zapisz, indeksuj i powiąż</button>
          <button class="sm-btn q-cancel" type="button">Anuluj</button>
        </div>
      `;

      const modeSel = box.querySelector(".q-mode");
      const textEl = box.querySelector(".q-text");
      const fileEl = box.querySelector(".q-file");
      const urlEl = box.querySelector(".q-url");
      const errEl = box.querySelector(".q-err");

      modeSel.addEventListener("change", () => {
        textEl.hidden = modeSel.value !== "text";
        fileEl.hidden = modeSel.value !== "file";
        urlEl.hidden = modeSel.value !== "url";
      });

      box.querySelector(".q-cancel").addEventListener("click", () => {
        state.resolvingQid = null;
        loadQuestions();
      });

      box.querySelector(".q-submit").addEventListener("click", async () => {
        errEl.hidden = true;
        const title = box.querySelector(".q-title").value.trim();
        const category = box.querySelector(".q-cat").value.trim() || "komunikaty";
        try {
          let created;
          let matchText = title;
          if (modeSel.value === "text") {
            const content = textEl.value.trim();
            created = await apiFetch("/api/admin/sources/text", {
              method: "POST",
              body: JSON.stringify({ title, content, category, active: true }),
            });
            matchText = `${title} ${content}`;
          } else if (modeSel.value === "file") {
            const f = fileEl.files?.[0];
            if (!f) throw new Error("Wybierz plik.");
            const fd = new FormData();
            fd.append("file", f);
            fd.append("category", category);
            fd.append("title", title || f.name);
            fd.append("active", "true");
            created = await apiFetch("/api/admin/sources/upload", { method: "POST", body: fd });
          } else {
            const url = urlEl.value.trim();
            created = await apiFetch("/api/admin/sources/url", {
              method: "POST",
              body: JSON.stringify({ url, title: title || url, category, active: true }),
            });
          }

          const linkRes = await apiFetch(`/api/admin/questions/unanswered/${qid}/link`, {
            method: "POST",
            body: JSON.stringify({
              document_id: created.document_id,
              source: created.source,
              auto_match_text: matchText,
            }),
          });
          state.resolvingQid = null;
          toast(`Dodano źródło "${created.source}" i powiązano ${linkRes.linked} pytań.`);
          await refreshAllData();
        } catch (err) {
          errEl.textContent = err.message;
          errEl.hidden = false;
        }
      });

      card.appendChild(box);
    }

    uWrap.appendChild(card);
  }
}

async function loadSudoUsers() {
  if (state.role !== "sudoadmin") return;
  const wrap = el("sudo-users-wrap");
  try {
    const data = await apiFetch("/api/admin/sudo/users");
    const users = data.users || [];
    if (!users.length) {
      wrap.innerHTML = `<div class="sm-caption">Brak użytkowników w users.json.</div>`;
      return;
    }
    wrap.innerHTML = `
      <div class="sm-table-wrap">
        <table class="sm-table">
          <thead><tr><th>Login</th><th>Rola</th><th>Dziś / Limit</th><th>Rozmowy</th><th>Wiad.</th><th>Akcja</th></tr></thead>
          <tbody>
            ${users.map((u) => `
              <tr>
                <td><b>${escapeHtml(u.username)}</b></td>
                <td>${pill(u.role, u.role === "sudoadmin" ? "error" : u.role === "admin" ? "indexed" : "inactive")}</td>
                <td>${u.used_today} / ${u.daily_limit || "∞"}</td>
                <td>${u.conversations_count}</td>
                <td>${u.messages_count}</td>
                <td>
                  <button class="sm-btn sm-btn-sm sudo-view-user" data-user="${escapeHtml(u.username)}" type="button">
                    <span class="sm-btn-text">Historia</span>
                  </button>
                </td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>
    `;
    wrap.querySelectorAll(".sudo-view-user").forEach((btn) => {
      btn.addEventListener("click", () => loadSudoUserHistory(btn.dataset.user));
    });
  } catch (err) {
    wrap.innerHTML = `<div class="sm-alert sm-alert-err">${escapeHtml(err.message)}</div>`;
  }
}

async function loadSudoUserHistory(username) {
  const wrap = el("sudo-history-wrap");
  wrap.innerHTML = `<div class="sm-caption"><span class="sm-pulse"></span> Ładowanie historii użytkownika ${escapeHtml(username)}…</div>`;
  try {
    const data = await apiFetch(`/api/admin/sudo/users/${encodeURIComponent(username)}/conversations`);
    const convs = data.conversations || [];
    if (!convs.length) {
      wrap.innerHTML = `<h3 style="margin-top:0;">${escapeHtml(username)}</h3><div class="sm-caption">Brak zapisanych rozmów.</div>`;
      return;
    }
    wrap.innerHTML = `<h3 style="margin-top:0;">Historia: ${escapeHtml(username)} (${convs.length})</h3>` +
      convs.map((c) => `
        <details class="sm-expander">
          <summary>${escapeHtml(c.title || "Nowa rozmowa")} · ${(c.messages || []).length} wiad.</summary>
          <div class="sm-expander-body">
            ${(c.messages || []).map((m) => `
              <div style="margin-bottom:0.45rem; padding-bottom:0.45rem; border-bottom:1px solid var(--sm-line);">
                <div class="sm-caption"><b>${m.role === "user" ? "TY" : "SCHOOLMATE"}</b></div>
                <div style="white-space:pre-wrap; font-size:0.82rem;">${escapeHtml(m.content || "")}</div>
              </div>
            `).join("")}
          </div>
        </details>
      `).join("");
  } catch (err) {
    wrap.innerHTML = `<div class="sm-alert sm-alert-err">${escapeHtml(err.message)}</div>`;
  }
}

async function refreshAllData() {
  await loadSummary();
  if (state.activeTab === "manage") await loadSources();
  if (state.activeTab === "questions") await loadQuestions();
  if (state.activeTab === "sudo") await loadSudoUsers();
}

function setupTabs() {
  document.querySelectorAll("[data-tab]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      state.activeTab = btn.dataset.tab;
      document.querySelectorAll("[data-tab]").forEach((b) => b.classList.toggle("active", b === btn));
      ["upload", "manage", "questions", "tester", "sudo"].forEach((t) => {
        el(`tab-${t}`).hidden = t !== state.activeTab;
      });
      await refreshAllData();
    });
  });

  document.querySelectorAll("[data-upmode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.uploadMode = btn.dataset.upmode;
      document.querySelectorAll("[data-upmode]").forEach((b) => b.classList.toggle("active", b === btn));
      ["file", "text", "url"].forEach((m) => {
        el(`up-pane-${m}`).hidden = m !== state.uploadMode;
      });
    });
  });
}

function setupUpload() {
  el("up-prio").addEventListener("input", (e) => {
    el("up-prio-val").textContent = Number(e.target.value).toFixed(1);
  });

  const dz = el("up-dropzone");
  const finput = el("up-file-input");

  const setFiles = (fileList) => {
    state.selectedFiles = Array.from(fileList || []);
    el("up-file-submit").disabled = state.selectedFiles.length === 0;
    el("up-file-list").textContent = state.selectedFiles.length
      ? `Wybrano (${state.selectedFiles.length}): ${state.selectedFiles.map((f) => f.name).join(", ")}`
      : "";
  };

  dz.addEventListener("click", () => finput.click());
  dz.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") finput.click(); });
  finput.addEventListener("change", () => setFiles(finput.files));
  dz.addEventListener("dragover", (e) => { e.preventDefault(); dz.classList.add("dragover"); });
  dz.addEventListener("dragleave", () => dz.classList.remove("dragover"));
  dz.addEventListener("drop", (e) => {
    e.preventDefault();
    dz.classList.remove("dragover");
    setFiles(e.dataTransfer.files);
  });

  el("up-file-submit").addEventListener("click", async () => {
    const fb = el("up-feedback");
    fb.innerHTML = "";
    for (const file of state.selectedFiles) {
      try {
        const meta = collectMetadata(state.selectedFiles.length > 1 ? file.name.replace(/\.[^.]+$/, "") : null);
        const fd = new FormData();
        fd.append("file", file);
        fd.append("category", meta.category);
        fd.append("title", meta.title || "");
        fd.append("description", meta.description || "");
        fd.append("active", String(meta.active));
        fd.append("priority", String(meta.priority));
        fd.append("valid_from", meta.valid_from || "");
        fd.append("valid_to", meta.valid_to || "");
        const res = await apiFetch("/api/admin/sources/upload", { method: "POST", body: fd });
        fb.innerHTML += `<div class="sm-alert sm-alert-ok">Dodano do kolejki: <code>${escapeHtml(res.source)}</code> (ID: <code>${escapeHtml(res.document_id)}</code>)</div>`;
      } catch (err) {
        fb.innerHTML += `<div class="sm-alert sm-alert-err">Błąd dla pliku <code>${escapeHtml(file.name)}</code>: ${escapeHtml(err.message)}</div>`;
      }
    }
    setFiles([]);
    await loadSummary();
  });

  el("up-text-submit").addEventListener("click", async () => {
    const fb = el("up-feedback");
    fb.innerHTML = "";
    try {
      const title = el("up-note-title").value.trim() || el("up-title").value.trim();
      const content = el("up-note-body").value;
      const meta = collectMetadata(title);
      const res = await apiFetch("/api/admin/sources/text", {
        method: "POST",
        body: JSON.stringify({ ...meta, title, content }),
      });
      fb.innerHTML = `<div class="sm-alert sm-alert-ok">Dodano notatkę do kolejki: <code>${escapeHtml(res.source)}</code> (ID: <code>${escapeHtml(res.document_id)}</code>)</div>`;
      el("up-note-body").value = "";
      await loadSummary();
    } catch (err) {
      fb.innerHTML = `<div class="sm-alert sm-alert-err">${escapeHtml(err.message)}</div>`;
    }
  });

  el("up-url-submit").addEventListener("click", async () => {
    const fb = el("up-feedback");
    fb.innerHTML = "";
    try {
      const url = el("up-url-input").value.trim();
      const meta = collectMetadata();
      const res = await apiFetch("/api/admin/sources/url", {
        method: "POST",
        body: JSON.stringify({ ...meta, url }),
      });
      fb.innerHTML = `<div class="sm-alert sm-alert-ok">Dodano URL do kolejki: <code>${escapeHtml(url)}</code> (ID: <code>${escapeHtml(res.document_id)}</code>)</div>`;
      el("up-url-input").value = "";
      await loadSummary();
    } catch (err) {
      fb.innerHTML = `<div class="sm-alert sm-alert-err">${escapeHtml(err.message)}</div>`;
    }
  });
}

function setupControls() {
  el("adm-mobile-btn").addEventListener("click", () => {
    el("admin-sidebar").classList.toggle("open");
    el("admin-backdrop").classList.toggle("open");
  });
  el("admin-backdrop").addEventListener("click", () => {
    el("admin-sidebar").classList.remove("open");
    el("admin-backdrop").classList.remove("open");
  });

  el("adm-refresh-btn").addEventListener("click", refreshAllData);
  el("adm-reindex-all-btn").addEventListener("click", async () => {
    await apiFetch("/api/admin/reindex-all", { method: "POST" });
    toast("Uruchomiono pełną reindeksację w tle.");
    await loadSummary();
  });

  el("mg-search").addEventListener("input", loadSources);
  el("mg-cat").addEventListener("change", loadSources);
  el("mg-status").addEventListener("change", loadSources);

  el("mg-enable-all").addEventListener("click", async () => {
    const res = await apiFetch("/api/admin/sources/bulk-active", {
      method: "POST",
      body: JSON.stringify({ active: true }),
    });
    toast(`Włączono wszystkie źródła (${res.updated_files} plików, ${res.updated_chunks} chunków).`);
    await refreshAllData();
  });
  el("mg-disable-all").addEventListener("click", async () => {
    const res = await apiFetch("/api/admin/sources/bulk-active", {
      method: "POST",
      body: JSON.stringify({ active: false }),
    });
    toast(`Wyłączono wszystkie źródła (${res.updated_files} plików, ${res.updated_chunks} chunków).`);
    await refreshAllData();
  });

  el("mg-detail-close").addEventListener("click", () => {
    state.selectedDocId = null;
    el("mg-detail-wrap").hidden = true;
  });

  el("q-show-resolved").addEventListener("change", loadQuestions);
  el("q-reset-all").addEventListener("click", async () => {
    const res = await apiFetch("/api/admin/questions/top/reset", { method: "POST" });
    toast(`Wyzerowano cały licznik pytań (usunięto ${res.deleted ?? 0} wpisów).`);
    await loadQuestions();
  });

  el("ts-run").addEventListener("click", async () => {
    const query = el("ts-query").value.trim();
    if (!query) return;
    const out = el("ts-results");
    out.innerHTML = `<div class="sm-caption"><span class="sm-pulse"></span> Przeszukuję indeks hybrydowy…</div>`;
    try {
      const res = await apiFetch("/api/admin/tester", {
        method: "POST",
        body: JSON.stringify({ query, answer_depth: el("ts-depth").value }),
      });
      const chunks = res.chunks || [];
      let html = `
        <div class="sm-grid-3" style="margin-bottom:0.85rem;">
          <div class="sm-card"><div class="sm-caption">Wystarczające trafienie</div><strong>${res.sufficient ? "TAK" : "NIE"}</strong></div>
          <div class="sm-card"><div class="sm-caption">Best relevance</div><strong>${Number(res.best_relevance || 0).toFixed(4)}</strong></div>
          <div class="sm-card"><div class="sm-caption">Zwrócone chunki</div><strong>${chunks.length}</strong></div>
        </div>
      `;
      if (!chunks.length) {
        html += `<div class="sm-alert sm-alert-warn">Brak chunków przekraczających próg trafności.</div>`;
      }
      chunks.forEach((ch, i) => {
        const badge = ch.is_current ? "AKTYWNY" : "NIEAKTYWNY / WYGASŁY";
        const title = ch.title || ch.source || "Źródło";
        html += `
          <details class="sm-expander" ${i < 3 ? "open" : ""}>
            <summary>#${i + 1} · ${escapeHtml(title)} · final=${Number(ch.final_score || 0).toFixed(4)} · rerank=${Number(ch.reranker_score || 0).toFixed(4)} [${badge}]</summary>
            <div class="sm-expander-body">
              <p class="sm-caption">Plik: <code>${escapeHtml(ch.source)}</code> · Kategoria: <code>${escapeHtml(ch.category)}</code> · Vector: <code>${Number(ch.vector_score || 0).toFixed(4)}</code> · BM25: <code>${Number(ch.bm25_score || 0).toFixed(4)}</code> · RRF: <code>${Number(ch.rrf_score || 0).toFixed(4)}</code> · Autorytet: <code>${Number(ch.authority_score || 0).toFixed(2)}</code></p>
              <pre style="white-space:pre-wrap; margin:0; font-family:inherit;">${escapeHtml(ch.text || "")}</pre>
            </div>
          </details>
        `;
      });
      out.innerHTML = html;
    } catch (err) {
      out.innerHTML = `<div class="sm-alert sm-alert-err">${escapeHtml(err.message)}</div>`;
    }
  });
}

let admRetryTimer = null;

function showAdminUnavailable() {
  el("admin-login-view").hidden = true;
  el("admin-app-view").hidden = true;
  el("admin-unavailable-view").hidden = false;
  el("adm-retry-status").textContent = "Automatyczna próba połączenia za 5 s…";
  if (admRetryTimer) clearTimeout(admRetryTimer);
  admRetryTimer = setTimeout(() => {
    admRetryTimer = null;
    initAdmin();
  }, 5000);
}

el("adm-retry-btn").addEventListener("click", () => {
  if (admRetryTimer) { clearTimeout(admRetryTimer); admRetryTimer = null; }
  initAdmin();
});

window.addEventListener("schoolmate:unauthorized", () => {
  if (admRetryTimer) { clearTimeout(admRetryTimer); admRetryTimer = null; }
  el("admin-unavailable-view").hidden = true;
  el("admin-app-view").hidden = true;
  el("admin-login-view").hidden = false;
});

async function initAdmin() {
  if (admRetryTimer) { clearTimeout(admRetryTimer); admRetryTimer = null; }
  try {
    await loadRuntimeConfig();
    const me = await apiFetch("/api/auth/me");
    el("admin-unavailable-view").hidden = true;
    if (!me.authenticated || !["admin", "sudoadmin"].includes(me.role)) {
      el("admin-login-view").hidden = false;
      el("admin-app-view").hidden = true;
      return;
    }
    state.role = me.role;
    el("tab-btn-sudo").hidden = me.role !== "sudoadmin";
    el("admin-login-view").hidden = true;
    el("admin-app-view").hidden = false;
    await refreshAllData();
  } catch (err) {
    if (err && err.isServiceUnavailable) {
      showAdminUnavailable();
      return;
    }
    el("admin-unavailable-view").hidden = true;
    el("admin-login-view").hidden = false;
    el("admin-app-view").hidden = true;
  }
}

el("admin-login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  el("adm-login-error").hidden = true;
  try {
    const data = await apiFetch("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({
        username: el("adm-user").value,
        password: el("adm-pass").value,
      }),
    });
    if (!["admin", "sudoadmin"].includes(data.role)) {
      throw new Error("To konto nie ma uprawnień administratora.");
    }
    if (data.token) setStoredToken(data.token);
    await initAdmin();
  } catch (err) {
    el("adm-login-error").textContent = err.message;
    el("adm-login-error").hidden = false;
  }
});

el("adm-logout-btn").addEventListener("click", async () => {
  try { await apiFetch("/api/auth/logout", { method: "POST" }); } catch { /* ignore */ }
  setStoredToken("");
  await initAdmin();
});

setupTabs();
setupUpload();
setupControls();
initAdmin();
