// POST { identifier, password }
// identifier: email address OR Roblox username
// -> { token, profile: { id, display_name, rbx_username, rbx_avatar_url } }
//
// Disambiguation: if identifier contains '@' → email lookup (existing users unaffected)
//                 otherwise              → rbx_username lookup (new no-email users)
//
// Deliberately the same error message for "not found" and "wrong password" —
// distinguishing them tells an attacker which accounts exist.
//
// BACKWARD COMPAT: also accepts { email, password } from old clients
// (the frontend sends { identifier } now, but any cached/bookmarked forms
// sending { email } still work since email always contains '@').

import { supabaseAdmin, newSessionToken, hashToken, verifySecret, json, safeHandler } from "./_lib/supabase.js";
import { findProfileByRobloxName } from "./_lib/profile-lookup.js";

async function handlerImpl(event) {
  if (event.httpMethod !== "POST") return json(405, { error: "Method not allowed" });

  let body;
  try { body = JSON.parse(event.body || "{}"); }
  catch { return json(400, { error: "Invalid JSON body" }); }

  // Accept both { identifier } (new) and { email } (legacy)
  const identifier = String(body.identifier || body.email || "").trim();
  const { password } = body;

  if (!identifier || !password) {
    return json(400, { error: "Username/email and password are required" });
  }

  const db = supabaseAdmin();
  const isEmail = identifier.includes("@");

  // Look up by email or rbx_username depending on identifier format
  // Roblox usernames are matched ignoring case; see _lib/profile-lookup.js.
  let profile, lookupErr;
  if (isEmail) {
    ({ data: profile, error: lookupErr } = await db
      .from("profiles").select("*").eq("email", identifier.toLowerCase()).maybeSingle());
  } else {
    ({ profile, error: lookupErr } = await findProfileByRobloxName(db, identifier));
  }

  // A failed lookup is not a wrong password. Saying "Incorrect username/email
  // or password" when the database is simply unreachable is what convinced
  // people during the outage that they had forgotten their password.
  if (lookupErr) {
    console.error("auth-login lookup failed:", lookupErr);
    return json(503, {
      error: "Can't reach the database right now. Your account is fine — try again in a minute.",
      code: "DB_UNAVAILABLE",
    });
  }

  // Same error for "not found" and "wrong password" — security by ambiguity
  if (!profile || !verifySecret(password, profile.password_salt, profile.password_hash)) {
    return json(401, { error: "Incorrect username/email or password" });
  }

  // Closed after the owner told us they're under 13 (profile-age-check.js).
  // Only said after the password matches, so it reveals nothing to a guesser.
  if (profile.closed_at) {
    return json(403, {
      error: "This account is closed because accounts are for players 13 and up. A parent or guardian can email privacy@adoptmehousetrading.com about it.",
      code: "account_closed",
    });
  }

  const token = newSessionToken();
  const { error: sessionErr } = await db.from("sessions").insert({
    profile_id: profile.id,
    token_hash: hashToken(token),
  });
  if (sessionErr) {
    console.error("auth-login session error:", sessionErr);
    return json(500, { error: "Couldn't start session" });
  }

  return json(200, {
    token,
    profile: {
      id: profile.id,
      display_name: profile.display_name,
      rbx_username: profile.rbx_username,
      rbx_avatar_url: profile.rbx_avatar_url,
    },
  });
}

export const handler = safeHandler(handlerImpl);
