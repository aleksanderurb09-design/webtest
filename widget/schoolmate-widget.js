/**
 * SchoolMate Embeddable Widget Foundation (Shadow DOM).
 * Przyszłe osadzenie na zewnętrznej stronie szkoły:
 *   <script type="module" src="https://twojadomena.pl/widget/schoolmate-widget.js"></script>
 *   <schoolmate-widget api-base="https://api.twojadomena.pl"></schoolmate-widget>
 */
class SchoolMateWidget extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._open = false;
    this._busy = false;
    this._messages = [];
  }

  connectedCallback() {
    this.render();
  }

  get apiBase() {
    return (this.getAttribute("api-base") || window.SCHOOLMATE_API_BASE || "").replace(/\/+$/, "");
  }

  async send(question) {
    const q = String(question || "").trim();
    if (!q || this._busy) return;
    const history = this._messages.filter((m) => !m.error).map((m) => ({ role: m.role, content: m.content }));
    this._messages.push({ role: "user", content: q });
    this._busy = true;
    this.render();

    try {
      const res = await fetch(`${this.apiBase}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: q, history, dev_mode: false }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      this._messages.push({ role: "assistant", content: data.answer || "", sources: data.sources || [] });
    } catch {
      this._messages.push({
        role: "assistant",
        error: true,
        content: "Nie udało się teraz połączyć z asystentem SchoolMate.",
      });
    } finally {
      this._busy = false;
      this.render();
    }
  }

  render() {
    const msgsHtml = this._messages.map((m) => `
      <div class="msg ${m.role}">
        <div class="lbl">${m.role === "user" ? "TY" : "SCHOOLMATE"}</div>
        <div>${String(m.content || "").replace(/</g, "&lt;").replace(/>/g, "&gt;")}</div>
      </div>
    `).join("");

    this.shadowRoot.innerHTML = `
      <style>
        :host { all: initial; font-family: "Inter", "Segoe UI", system-ui, sans-serif; position: fixed; right: 20px; bottom: 20px; z-index: 99999; }
        .fab { width: 56px; height: 56px; border-radius: 50%; border: 1px solid #bb70ee66; background: linear-gradient(130deg, #64259a, #8431af); color: #fff; font-size: 22px; cursor: pointer; box-shadow: 0 8px 24px #00000055; }
        .panel { width: min(370px, calc(100vw - 24px)); height: min(520px, calc(100vh - 96px)); background: #0f0c1b; color: #f4effc; border: 1px solid #a369db45; border-radius: 18px; display: flex; flex-direction: column; overflow: hidden; box-shadow: 0 16px 40px #00000075; margin-bottom: 12px; }
        .head { padding: 12px 14px; background: #161024; border-bottom: 1px solid #ffffff14; display: flex; justify-content: space-between; align-items: center; font-weight: 700; font-size: 14px; }
        .body { flex: 1; overflow-y: auto; padding: 12px; display: flex; flex-direction: column; gap: 8px; }
        .msg { padding: 9px 11px; border-radius: 12px; font-size: 13px; line-height: 1.5; background: #1b1426; border: 1px solid #ffffff12; }
        .msg.user { background: #171322; }
        .lbl { font-size: 10px; color: #bd9cd9; letter-spacing: 1px; margin-bottom: 3px; font-weight: 700; }
        form { display: flex; gap: 6px; padding: 10px; border-top: 1px solid #ffffff14; background: #151021; }
        input { flex: 1; background: #20172d; border: 1px solid #ffffff22; border-radius: 10px; padding: 8px 10px; color: #f4effc; font-size: 13px; outline: none; }
        button.send { background: linear-gradient(110deg, #64259a, #8431af); border: 0; border-radius: 10px; padding: 0 12px; color: #fff; cursor: pointer; font-weight: 600; }
      </style>
      ${this._open ? `
        <div class="panel" role="dialog" aria-label="SchoolMate Chat">
          <div class="head">
            <span>✦ SchoolMate · IV LO</span>
            <button id="close" style="background:none;border:0;color:#b8adc9;cursor:pointer;font-size:16px;">✕</button>
          </div>
          <div class="body">${msgsHtml || '<div class="msg">Zapytaj o sprawy szkolne IV LO „Lotnik”.</div>'}</div>
          <form id="f">
            <input id="q" placeholder="Napisz pytanie..." ${this._busy ? "disabled" : ""}>
            <button class="send" type="submit" ${this._busy ? "disabled" : ""}>Wyślij</button>
          </form>
        </div>
      ` : ""}
      <div style="display:flex; justify-content:flex-end;">
        <button id="fab" class="fab" aria-label="Otwórz SchoolMate">✦</button>
      </div>
    `;

    this.shadowRoot.getElementById("fab").addEventListener("click", () => {
      this._open = !this._open;
      this.render();
    });
    const closeBtn = this.shadowRoot.getElementById("close");
    if (closeBtn) closeBtn.addEventListener("click", () => { this._open = false; this.render(); });
    const form = this.shadowRoot.getElementById("f");
    if (form) {
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        const inp = this.shadowRoot.getElementById("q");
        this.send(inp.value);
      });
    }
  }
}

if (!customElements.get("schoolmate-widget")) {
  customElements.define("schoolmate-widget", SchoolMateWidget);
}
