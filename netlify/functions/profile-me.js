// GET, Authorization: Bearer <token>
// -> { profile }

import {  requireProfile, json, safeHandler } from "./_lib/supabase.js";

async function handlerImpl(event) {
  if (event.httpMethod !== "GET") {
    return json(405, { error: "Method not allowed" });
  }

  const profile = await requireProfile(event);
  if (!profile) {
    return json(401, { error: "Not signed in" });
  }

  return json(200, {
    profile: {
      id: profile.id,
      display_name: profile.display_name,
      rbx_username: profile.rbx_username,
      rbx_user_id: profile.rbx_user_id,
      rbx_avatar_url: profile.rbx_avatar_url,
      is_data_team_member: profile.is_data_team_member || false,
      is_builder: profile.is_builder || false,
      // false until an account made before the 13+ check answers it once
      age_checked: Boolean(profile.age_checked_at),
      younger_player: Boolean(profile.younger_player),
    },
  });
}

export const handler = safeHandler(handlerImpl);
