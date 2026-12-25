import { CATEGORY_LABELS } from "./api.js";

// Mounts an item picker into `container`. Returns { getSelected() }.
// `container` must contain these child elements with these exact ids,
// scoped by the optional `prefix` (so multiple pickers can coexist on one page):
//   {prefix}category-tabs, {prefix}item-search, {prefix}item-results, {prefix}selected-items
//
// Supports quantities: clicking an item already in the selection adds
// another of it. A small × button on the tile's own qty badge removes one
// (or the whole thing at qty 1) directly from the grid — no need to
// scroll to the chip list just to back out of a click.
//
// Pets specifically also get variant (Regular/Neon/Mega Neon) and potion
// (None/Ride/Fly/Ride+Fly) selectors on their chip — these are two
// independent axes that multiply a pet's actual trade value (same model
// Elvebredd/Traderie/AdoptMeValues all use), not cosmetic flavor text.
export const PET_CATEGORY = "adopt_me_pets";
export const VARIANT_LABELS = { regular: "Regular", neon: "Neon", mega_neon: "Mega Neon" };
export const POTION_LABELS = { none: "No Potion", ride: "Ride", fly: "Fly", fly_ride: "Fly + Ride" };

// Matches an item by our name or by its current official name (it.aliases).
// Returns null for no match, else { alias } where alias is set only when the
// official name is what matched, so the tile can show the name they typed.
export function matchItem(it, search) {
  const q = search.trim().toLowerCase();
  if (it.name.toLowerCase().includes(q)) return { alias: null };
  const alias = (it.aliases || []).find((a) => a.toLowerCase().includes(q));
  return alias ? { alias } : null;
}

export function mountItemPicker(container, prefix = "") {
  const categories = Object.keys(CATEGORY_LABELS);
  const catalogsByCategory = {};
  let activeCategory = categories[0];
  const selected = []; // [{ category, id, name, image, qty, variant?, potion? }]
  const MAX_QTY = 20;

  const el = (id) => container.querySelector(`#${prefix}${id}`);

  const tabs = el("category-tabs");
  tabs.innerHTML = categories
    .map((c) => `<button data-cat="${c}" class="${c === activeCategory ? "active" : ""}">${CATEGORY_LABELS[c]}</button>`)
    .join("");

  function escapeHtml(str) {
    return String(str).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  function variantPrefix(it) {
    if (it.category !== PET_CATEGORY) return "";
    const bits = [];
    if (it.variant && it.variant !== "regular") bits.push(VARIANT_LABELS[it.variant]);
    if (it.potion && it.potion !== "none") bits.push(`(${{ ride: "R", fly: "F", fly_ride: "FR" }[it.potion]})`);
    return bits.length ? bits.join(" ") + " " : "";
  }

  const valuesByCategory = {};

  async function loadCategory(cat) {
    const segments = location.pathname.split("/").filter(Boolean);
    const depthLevel = location.pathname.endsWith("/") ? segments.length : segments.length - 1;
    const depth = "../".repeat(Math.max(0, depthLevel));

    if (!catalogsByCategory[cat]) {
      catalogsByCategory[cat] = await fetch(`${depth}data/${cat}.json`).then((r) => r.json());
    }
    if (!valuesByCategory[cat]) {
      // Community value ranges, derived from our own verified trades — not
      // essential to the picker working, so a failure here is silent.
      try {
        const res = await fetch(`/.netlify/functions/item-values-list?category=${cat}`).then((r) => r.json());
        valuesByCategory[cat] = res.values || [];
      } catch {
        valuesByCategory[cat] = [];
      }
    }
    renderResults();
  }

  function findValueRanges(item) {
    return (valuesByCategory[item.category] || []).filter(
      (v) => v.item_id === item.id && (v.variant || null) === (item.variant || null) && (v.potion || null) === (item.potion || null)
    );
  }

  function findSelected(id, category) {
    return selected.find((s) => s.id === id && s.category === category);
  }

  function renderResults() {
    const search = el("item-search").value;
    const items = (catalogsByCategory[activeCategory] || [])
      .filter((it) => matchItem(it, search))
      .slice(0, 60);

    el("item-results").innerHTML = items
      .map((it) => {
        const existing = findSelected(it.id, it.category);
        const { alias } = matchItem(it, search);
        const valueRanges = findValueRanges({ ...it, variant: null, potion: null });
        const valueHtml = valueRanges
          .map((v) => {
            const range = v.value_low === v.value_high ? `${v.value_low}` : `${v.value_low}-${v.value_high}`;
            const label = v.source === "verified" ? "Verified" : "Data Team";
            return `<span class="result-value ${v.source}" title="From ${v.sample_size} ${v.source === "verified" ? "verified trade" : "Data Team submission"}${v.sample_size === 1 ? "" : "s"}">${range} ${v.value_unit} <em>${label}</em></span>`;
          })
          .join("");
        return `<div class="result-item ${existing ? "selected" : ""}"
                    data-id="${it.id}" data-cat="${it.category}">
                    ${
                      existing
                        ? `<span class="result-qty-badge" data-remove-one="${it.id}" data-remove-cat="${it.category}" title="Click to remove one">${existing.qty}<span class="badge-x">×</span></span>`
                        : ""
                    }
                    <img src="${it.image}" alt="" loading="lazy">${escapeHtml(it.name)}${alias ? `<small style="display:block;color:var(--muted)">aka ${escapeHtml(alias)}</small>` : ""}
                    ${valueHtml}
                  </div>`;
      })
      .join("");

    el("item-results").querySelectorAll(".result-item").forEach((resultEl) => {
      resultEl.addEventListener("click", (e) => {
        const badge = e.target.closest("[data-remove-one]");
        const item = catalogsByCategory[activeCategory].find((i) => i.id === resultEl.dataset.id);
        const existing = findSelected(item.id, item.category);

        if (badge && existing) {
          // Clicked the qty badge itself — remove one instead of adding.
          existing.qty -= 1;
          if (existing.qty <= 0) {
            const idx = selected.indexOf(existing);
            selected.splice(idx, 1);
          }
        } else if (existing) {
          existing.qty = Math.min(MAX_QTY, existing.qty + 1);
        } else {
          // aliases only exist for searching, so keep them out of saved offers
          const { aliases, ...picked } = item;
          const entry = { ...picked, qty: 1 };
          if (item.category === PET_CATEGORY) {
            entry.variant = "regular";
            entry.potion = "none";
          }
          selected.push(entry);
        }
        renderResults();
        renderSelected();
      });
    });
  }

  function renderSelected() {
    el("selected-items").innerHTML = selected
      .map((it, i) => {
        const petControls =
          it.category === PET_CATEGORY
            ? `<div class="pet-modifiers">
                <label>
                  <span class="pet-modifier-label">Variant</span>
                  <select data-i="${i}" data-field="variant">
                    ${Object.entries(VARIANT_LABELS).map(([k, l]) => `<option value="${k}" ${it.variant === k ? "selected" : ""}>${l}</option>`).join("")}
                  </select>
                </label>
                <label>
                  <span class="pet-modifier-label">Potion</span>
                  <select data-i="${i}" data-field="potion">
                    ${Object.entries(POTION_LABELS).map(([k, l]) => `<option value="${k}" ${it.potion === k ? "selected" : ""}>${l}</option>`).join("")}
                  </select>
                </label>
              </div>`
            : "";
        return `
        <div class="selected-chip">
          <div class="chip-top">
            <img src="${it.image}" alt="">
            <span class="chip-name">${escapeHtml(variantPrefix(it) + it.name)}</span>
            <button data-i="${i}" data-action="remove" class="chip-remove" title="Remove">×</button>
          </div>
          ${petControls}
          <div class="chip-footer">
            <div class="qty-stepper">
              <button data-i="${i}" data-action="dec">−</button>
              <span class="qty-num">${it.qty}</span>
              <button data-i="${i}" data-action="inc">+</button>
            </div>
          </div>
        </div>`;
      })
      .join("");

    el("selected-items")
      .querySelectorAll("button[data-action]")
      .forEach((btn) => {
        btn.addEventListener("click", () => {
          const i = Number(btn.dataset.i);
          if (btn.dataset.action === "remove") {
            selected.splice(i, 1);
          } else if (btn.dataset.action === "inc") {
            selected[i].qty = Math.min(MAX_QTY, selected[i].qty + 1);
          } else if (btn.dataset.action === "dec") {
            selected[i].qty -= 1;
            if (selected[i].qty <= 0) selected.splice(i, 1);
          }
          renderResults();
          renderSelected();
        });
      });

    el("selected-items")
      .querySelectorAll("select[data-field]")
      .forEach((sel) => {
        sel.addEventListener("change", () => {
          const i = Number(sel.dataset.i);
          selected[i][sel.dataset.field] = sel.value;
          renderSelected();
        });
      });
  }

  tabs.querySelectorAll("button").forEach((btn) => {
    btn.addEventListener("click", async () => {
      activeCategory = btn.dataset.cat;
      tabs.querySelectorAll("button").forEach((b) => b.classList.toggle("active", b === btn));
      await loadCategory(activeCategory);
    });
  });

  el("item-search").addEventListener("input", renderResults);

  loadCategory(activeCategory);

  return { getSelected: () => selected };
}
