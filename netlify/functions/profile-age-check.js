// POST { birth_month, birth_year } -> { ok: true, younger_player }
//
// The one-time birthday question for accounts made before sign-up asked for
// it (profiles.age_checked_at is null). The profile page shows it until it's
// answered, and content endpoints refuse with ageCheckResponse() meanwhile.
// The birth month/year are never stored, only the outcome.
//
// 13+: record that the check happened.
// Under 13: the account stays, in younger-player mode (_lib/younger.js).
// Anything they typed before is taken off the site: email, a typed display
// name (replaced with a random "TraderNNNNN"), builder profile, listing and
// registry descriptions, theme notes and video links, titles (rebuilt from
// the house or category), and messages on pending offers. Photos, items and
// trade history stay.
//
// An account that already answered can't answer again, so nobody can change
// their age after seeing what happens.

import {
  supabaseAdmin, requireProfile, json, safeHandler, forgetProfileSessions,
} from "./_lib/supabase.js";
import { invalidate } from "./_lib/cache.js";
import { parseBirth, isUnder13 } from "./_lib/age.js";
import { youngerPlayerTitle, youngerPlayerDisplayName, YOUNGER_PLAYER_NOTE } from "./_lib/younger.js";

async function scrubTypedText(db, profile) {
  const displayName = await youngerPlayerDisplayName(db);

  await db.from("profiles").update({
    younger_player: true,
    age_checked_at: new Date().toISOString(),
    email: null,
    display_name: displayName,
    is_builder: false,
    builder_bio: null,
  }).eq("id", profile.id);

  const { data: listings } = await db.from("listings")
    .select("id, category, house_id, listing_type, title")
    .eq("profile_id", profile.id).eq("status", "active");
  for (const l of listings || []) {
    let title = l.title;
    try { title = (await youngerPlayerTitle(l.category, l.house_id, l.listing_type)) || title; }
    catch (err) { console.warn("age-check: house names unavailable:", err.message); }
    await db.from("listings").update({ title, description: null, theme_note: null, video_url: null }).eq("id", l.id);
  }

  const { data: entries } = await db.from("build_registry")
    .select("id, category, house_id, title")
    .eq("profile_id", profile.id).neq("status", "removed");
  for (const e of entries || []) {
    let title = e.title;
    try { title = (await youngerPlayerTitle(e.category, e.house_id, null)) || title; }
    catch (err) { console.warn("age-check: house names unavailable:", err.message); }
    await db.from("build_registry").update({ title, description: null }).eq("id", e.id);
  }

  await db.from("offers").update({ message: null })
    .eq("offering_profile_id", profile.id).eq("status", "pending");
}

async function handlerImpl(event) {
  if (event.httpMethod !== "POST") return json(405, { error: "Method not allowed" });

  const profile = await requireProfile(event);
  if (!profile) return json(401, { error: "Not signed in" });
  if (profile.age_checked_at) return json(200, { ok: true, younger_player: Boolean(profile.younger_player) });

  let body;
  try { body = JSON.parse(event.body || "{}"); }
  catch { return json(400, { error: "Invalid JSON body" }); }

  const birth = parseBirth(body.birth_month, body.birth_year);
  if (!birth) return json(400, { error: "Pick your birth month and year" });

  const db = supabaseAdmin();

  if (isUnder13(birth)) {
    await scrubTypedText(db, profile);
    await forgetProfileSessions(db, profile.id);
    await Promise.all([
      invalidate("listings:list:"),
      invalidate("registry:list:"),
      invalidate("builders:list:"),
    ]);
    return json(200, { ok: true, younger_player: true, message: YOUNGER_PLAYER_NOTE });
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
  return json(200, { ok: true, younger_player: false });
}

export const handler = safeHandler(handlerImpl);
