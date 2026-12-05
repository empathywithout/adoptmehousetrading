// POST body: { listing_id | builder_profile_id | registry_entry_id, reason, details }
// -> { ok: true }
//
// No auth required to report — reporting shouldn't have a barrier. This
// doesn't take anything down automatically; it logs the report with
// status 'open' for review in the admin dashboard's Reports tab, since
// listings, builder bios and registry entries all post without pre-approval.
//
// Exactly one target per report (enforced here and by reports_one_target in
// migration-032). Builder reports point at the profile, registry reports at
// the build_registry row.

import {  supabaseAdmin, json, safeHandler } from "./_lib/supabase.js";

const VALID_REASONS = [
  "crosstrading",
  "proxy_trading",
  "misrepresented_clone",
  "scam_or_no_show",
  "personal_info",
  "inappropriate_content",
  "other",
];

const TARGET_FIELDS = ["listing_id", "builder_profile_id", "registry_entry_id"];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function handlerImpl(event) {
  if (event.httpMethod !== "POST") {
    return json(405, { error: "Method not allowed" });
  }

  let body;
  try {
    body = JSON.parse(event.body || "{}");
  } catch {
    return json(400, { error: "Invalid JSON body" });
  }

  const { reason, details } = body;
  const targets = TARGET_FIELDS.filter((f) => body[f]);
  if (targets.length !== 1 || !UUID_RE.test(String(body[targets[0]]))) {
    return json(400, { error: "Report exactly one listing, builder or build." });
  }
  if (!VALID_REASONS.includes(reason)) {
    return json(400, { error: "Pick a reason for the report." });
  }

  const db = supabaseAdmin();
  const { error } = await db.from("reports").insert({
    [targets[0]]: body[targets[0]],
    reason,
    details: details ? String(details).slice(0, 1000) : null,
  });

  if (error) {
    console.error(error);
    return json(500, { error: "Couldn't submit report" });
  }

  return json(200, { ok: true });
}

export const handler = safeHandler(handlerImpl);
