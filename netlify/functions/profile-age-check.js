// POST { birth_month, birth_year } -> { ok: true } | { closed: true, message }
//
// The one-time birthday question for accounts made before sign-up asked for
// it (profiles.age_checked_at is null). The profile page shows it until it's
// answered, and content endpoints refuse with ageCheckResponse() meanwhile.
//
// 13+: record that the check happened. The birth month/year are not stored.
// Under 13: close the account (closeProfile: content soft-removed, taken off
// Find a Builder, pending offers withdrawn, signed out everywhere) and tell
// them they can keep browsing. A parent can email privacy@ for full deletion.
//
// An account that already answered can't answer again, so nobody can change
// their age after seeing what happens.

import {
  supabaseAdmin, requireProfile, json, safeHandler, forgetProfileSessions, closeProfile,
} from "./_lib/supabase.js";
import { invalidate } from "./_lib/cache.js";
import { parseBirth, isUnder13, UNDER_13_MESSAGE } from "./_lib/age.js";

async function handlerImpl(event) {
  if (event.httpMethod !== "POST") return json(405, { error: "Method not allowed" });

  const profile = await requireProfile(event);
  if (!profile) return json(401, { error: "Not signed in" });
  if (profile.age_checked_at) return json(200, { ok: true });

  let body;
  try { body = JSON.parse(event.body || "{}"); }
  catch { return json(400, { error: "Invalid JSON body" }); }

  const birth = parseBirth(body.birth_month, body.birth_year);
  if (!birth) return json(400, { error: "Pick your birth month and year" });

  const db = supabaseAdmin();

  if (isUnder13(birth)) {
    await closeProfile(db, profile.id, "under_13");
    await Promise.all([
      invalidate("listings:list:"),
      invalidate("registry:list:"),
      invalidate("builders:list:"),
    ]);
    return json(200, {
      closed: true,
      message: `${UNDER_13_MESSAGE} Your account has been closed and your listings are hidden. A parent or guardian can email privacy@adoptmehousetrading.com to have it deleted.`,
    });
  }

  const { error } = await db
    .from("profiles")
    .update({ age_checked_at: new Date().toISOString() })
    .eq("id", profile.id);
  if (error) {
    console.error("profile-age-check update failed:", JSON.stringify(error));
    return json(500, { error: "Couldn't save that, try again" });
  }
  await forgetProfileSessions(db, profile.id);
  return json(200, { ok: true });
}

export const handler = safeHandler(handlerImpl);
