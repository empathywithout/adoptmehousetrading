// Shared "Report this ..." link + modal for builder profiles and registry
// entries. Listings keep their own modal in listings/listing.html (same
// markup and reasons); this module exists so the other two public surfaces
// with free text and photos get a report path without a third copy.
//
// mountReportLink(container, { target: "builder" | "registry", id, noun })
// appends a small "Report this <noun>" link to `container` and wires it to a
// modal that posts to report-create. No sign-in needed, same as listings.

// Same order as the listing modal so the options read the same everywhere.
const REASONS = [
  ["crosstrading", "Crosstrading (Robux/real money/outside Adopt Me)"],
  ["misrepresented_clone", "Misrepresented original/cloned status"],
  ["scam_or_no_show", "Scam or no-show"],
  ["personal_info", "Shares personal info (real name, age, school, socials, Roblox username)"],
  ["inappropriate_content", "Inappropriate text or image"],
  ["other", "Other"],
];

function escapeHtml(str) {
  return String(str).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

let modal = null;
let current = null;

function ensureModal() {
  if (modal) return modal;
  modal = document.createElement("div");
  modal.id = "report-modal";
  modal.style.cssText = "display:none;position:fixed;inset:0;z-index:1000;background:rgba(0,0,0,0.5);align-items:center;justify-content:center;padding:16px;";
  modal.innerHTML = `
    <div style="background:var(--surface);border-radius:16px;padding:28px;max-width:440px;width:100%;box-shadow:0 8px 40px rgba(0,0,0,0.18);">
      <h2 id="report-modal-title" style="font-family:var(--font-display);font-size:20px;margin:0 0 6px;">Report</h2>
      <p style="font-size:13.5px;color:var(--muted);margin:0 0 18px;">Let us know what's wrong. Reports are reviewed by our team.</p>
      <label class="field-label" for="report-reason-modal">Reason</label>
      <select id="report-reason-modal" style="width:100%;margin-bottom:16px;">
        ${REASONS.map(([v, label]) => `<option value="${v}">${escapeHtml(label)}</option>`).join("")}
      </select>
      <label class="field-label" for="report-notes-modal">Additional details <span style="font-weight:400;color:var(--muted);">(optional)</span></label>
      <textarea id="report-notes-modal" maxlength="1000" placeholder="Any extra context that helps us review faster..." style="width:100%;min-height:80px;margin-bottom:16px;resize:vertical;box-sizing:border-box;"></textarea>
      <div id="report-modal-error" class="error-box" hidden style="margin-bottom:12px;"></div>
      <div id="report-modal-success" class="success-box" hidden style="margin-bottom:12px;"></div>
      <div style="display:flex;gap:10px;justify-content:flex-end;">
        <button type="button" id="report-modal-cancel" class="btn" style="background:var(--surface-2);color:var(--ink);">Cancel</button>
        <button type="button" id="report-modal-submit" class="btn-sm decline" style="padding:10px 20px;font-size:14px;">Submit Report</button>
      </div>
    </div>`;
  document.body.appendChild(modal);

  const close = () => { modal.style.display = "none"; };
  modal.querySelector("#report-modal-cancel").addEventListener("click", close);
  modal.addEventListener("click", (e) => { if (e.target === modal) close(); });

  modal.querySelector("#report-modal-submit").addEventListener("click", async () => {
    const btn = modal.querySelector("#report-modal-submit");
    const errEl = modal.querySelector("#report-modal-error");
    const okEl = modal.querySelector("#report-modal-success");
    errEl.hidden = true;
    okEl.hidden = true;
    btn.disabled = true;
    btn.textContent = "Submitting…";
    try {
      const body = {
        reason: modal.querySelector("#report-reason-modal").value,
        details: modal.querySelector("#report-notes-modal").value.trim() || null,
      };
      if (current.target === "builder") body.builder_profile_id = current.id;
      else body.registry_entry_id = current.id;
      const res = await fetch("/.netlify/functions/report-create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Couldn't submit report.");
      okEl.textContent = "Thanks, our team will review this.";
      okEl.hidden = false;
      modal.querySelector("#report-notes-modal").value = "";
      setTimeout(close, 2000);
    } catch (err) {
      errEl.textContent = err.message || "Couldn't submit report.";
      errEl.hidden = false;
    } finally {
      btn.disabled = false;
      btn.textContent = "Submit Report";
    }
  });
  return modal;
}

export function mountReportLink(container, { target, id, noun }) {
  if (!container || !id) return;
  const wrap = document.createElement("div");
  wrap.style.cssText = "margin-top:28px;";
  wrap.innerHTML = `<button type="button" class="report-link" style="background:none;border:none;padding:0;color:var(--muted);font-size:12.5px;cursor:pointer;text-decoration:underline;text-underline-offset:2px;">Report this ${escapeHtml(noun)}</button>`;
  container.appendChild(wrap);
  wrap.querySelector("button").addEventListener("click", () => {
    const m = ensureModal();
    current = { target, id };
    m.querySelector("#report-modal-title").textContent = `Report this ${noun}`;
    m.querySelector("#report-modal-error").hidden = true;
    m.querySelector("#report-modal-success").hidden = true;
    m.style.display = "flex";
  });
}
