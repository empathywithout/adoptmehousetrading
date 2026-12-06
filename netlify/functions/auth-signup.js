// POST { password, display_name, rbx_username, rbx_user_id, avatar_url, birth_month, birth_year, email? }
// -> { token, profile: { id, display_name, rbx_username, rbx_avatar_url } }
//
// Email is optional. If omitted the user is warned they can't reset their password.
// If provided it must be a valid address and is stored for password recovery only
// (never shown publicly).
//
// Login identifier:
//   - With email:    login with email + password
//   - Without email: login with rbx_username + password
//
// Roblox username is still existence-checked via roblox-lookup.js on the client
// before this endpoint is called. rbx_user_id is Roblox's stable numeric ID —
// stored so that if a user later renames their Roblox account we can still
// identify them.

//
// Age (COPPA). birth_month/birth_year are checked here and never stored.
// Under 13 still gets an account, in younger-player mode (_lib/younger.js):
// no email is kept, the display name is a random "TraderNNNNN" (nothing
// typed, and their Roblox username stays private), and the account is flagged younger_player. Every account is saved
// with age_checked_at so it's never asked again. See _lib/age.js.

import { supabaseAdmin, newSessionToken, hashToken, newSecretSalt, hashSecret, json, safeHandler } from "./_lib/supabase.js";
import { parseBirth, isUnder13 } from "./_lib/age.js";
import { youngerPlayerDisplayName } from "./_lib/younger.js";

async function handlerImpl(event) {
  if (event.httpMethod !== "POST") return json(405, { error: "Method not allowed" });

  let body;
  try { body = JSON.parse(event.body || "{}"); }
  catch { return json(400, { error: "Invalid JSON body" }); }

  const { email, password, display_name, rbx_username, rbx_user_id, avatar_url, birth_month, birth_year } = body;

  const birth = parseBirth(birth_month, birth_year);
  if (!birth) return json(400, { error: "Pick your birth month and year" });
  const younger = isUnder13(birth);

  // Password
  if (!password || String(password).length < 8) {
    return json(400, { error: "Password must be at least 8 characters" });
  }

  // Display name
  const cleanDisplayName = String(display_name || "").trim();
  if (!younger && (cleanDisplayName.length < 2 || cleanDisplayName.length > 24)) {
    return json(400, { error: "Display name must be 2–24 characters" });
  }

  // Roblox username + user ID always required
  if (!rbx_username || !rbx_user_id) {
    return json(400, { error: "Missing rbx_username or rbx_user_id — look up the username first" });
  }

  // Email: optional but must be valid if provided
  const cleanEmail = !younger && email ? String(email).trim().toLowerCase() : null;
  if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return json(400, { error: "Enter a valid email address" });
  }

  const db = supabaseAdmin();

  // Uniqueness checks — run in parallel
  const [emailCheck, nameCheck, rbxCheck] = await Promise.all([
    cleanEmail
      ? db.from("profiles").select("id").eq("email", cleanEmail).maybeSingle()
      : Promise.resolve({ data: null }),
    younger
      ? Promise.resolve({ data: null })
      : db.from("profiles").select("id").eq("display_name", cleanDisplayName).maybeSingle(),
    // Ignoring case, same as login (see _lib/profile-lookup.js), so one Roblox
    // account can't end up with two profiles that differ only in capitals.
    db.from("profiles").select("id").eqIgnoreCase("rbx_username", rbx_username).limit(1),
  ]);

  if (emailCheck.data) {
    return json(409, { error: "An account with that email already exists — try logging in instead" });
  }
  if (nameCheck.data && !younger) {
    return json(409, { error: "That display name is taken — try another" });
  }
  if (rbxCheck.data?.length) {
    return json(409, { error: "That Roblox username is already linked to an account — try logging in instead" });
  }

  const salt = newSecretSalt();
  const { data: profile, error } = await db
    .from("profiles")
    .insert({
      email: cleanEmail,          // null if not provided — column is now nullable
      password_hash: hashSecret(password, salt),
      password_salt: salt,
      display_name: younger ? await youngerPlayerDisplayName(db) : cleanDisplayName,
      rbx_username,
      rbx_user_id,
      rbx_avatar_url: avatar_url || null,
      age_checked_at: new Date().toISOString(),
      younger_player: younger,
    })
    .select()
    .single();

  if (error) {
    console.error("auth-signup error:", error);
    return json(500, { error: "Couldn't create account" });
  }

  const token = newSessionToken();
  const { error: sessionErr } = await db.from("sessions").insert({
    profile_id: profile.id,
    token_hash: hashToken(token),
  });
  if (sessionErr) {
    console.error("auth-signup session error:", sessionErr);
    return json(500, { error: "Couldn't start session" });
  }

  return json(200, {
    token,
    profile: {
      id: profile.id,
      display_name: profile.display_name,
      rbx_username: profile.rbx_username,
      rbx_avatar_url: profile.rbx_avatar_url,
      younger_player: Boolean(profile.younger_player),
    },
  });
}

export const handler = safeHandler(handlerImpl);
