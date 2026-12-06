// POST, Authorization: Bearer <token>
// body: { is_builder, builder_bio, commission_status, builder_themes, featured_registry_entry_id }
// -> { profile }

import { supabaseAdmin, requireProfile, json, safeHandler, ageCheckResponse } from "./_lib/supabase.js";
import { youngerPlayerBlock } from "./_lib/younger.js";
import { invalidate } from "./_lib/cache.js";

const VALID_THEMES = [
  "cutecore",
  "coquette",
  "cottagecore",
  "cozy",
  "gothic",
  "cutegoth",
  "cottagegoth",
  "realism",
  "fairycore",
  "nature",
  "garden",
  "japanese",
  "modern",
  "minimalist",
  "medieval",
  "dark_academia",
  "royal",
  "victorian",
  "vintage",
  "beach",
  "tropical",
  "farmhouse",
  "autumn",
  "winter_cabin",
  "spring",
  "fantasy",
  "horror",
  "holiday_seasonal",
  "custom_theme",
];

async function handlerImpl(event) {
  if (event.httpMethod !== "POST") {
    return json(405, { error: "Method not allowed" });
  }

  const profile = await requireProfile(event);
  if (!profile) {
    return json(401, { error: "Not signed in" });
  }
  const ageBlock = ageCheckResponse(profile);
  if (ageBlock) return ageBlock;
  const youngerBlock = youngerPlayerBlock(profile);
  if (youngerBlock) return youngerBlock;

  let body;
  try {
    body = JSON.parse(event.body || "{}");
  } catch {
    return json(400, { error: "Invalid JSON body" });
  }

  const { is_builder, builder_bio, commission_status, builder_themes, featured_registry_entry_id, builder_avatar_url } = body;

  const patch = {};
  if (typeof is_builder === "boolean") patch.is_builder = is_builder;
  if (builder_bio !== undefined) patch.builder_bio = builder_bio ? String(builder_bio).slice(0, 500) : null;
  if (["open", "closed"].includes(commission_status)) patch.commission_status = commission_status;
  if (Array.isArray(builder_themes)) patch.builder_themes = builder_themes.filter((t) => VALID_THEMES.includes(t));
  if (builder_avatar_url !== undefined) {
    patch.builder_avatar_url = builder_avatar_url
      ? String(builder_avatar_url).slice(0, 500)
      : null;
  }

  const db = supabaseAdmin();

  if (featured_registry_entry_id !== undefined) {
    if (featured_registry_entry_id === null) {
      patch.featured_registry_entry_id = null;
    } else {
      // Must actually be one of this profile's own registered builds —
      // otherwise someone could feature another builder's build as their own.
      const { data: owned } = await db
        .from("build_registry")
        .select("id")
        .eq("id", featured_registry_entry_id)
        .eq("profile_id", profile.id)
        .maybeSingle();
      if (!owned) {
        return json(400, { error: "That build isn't one of yours" });
      }
      patch.featured_registry_entry_id = featured_registry_entry_id;
    }
  }

  const { data, error } = await db.from("profiles").update(patch).eq("id", profile.id).select().single();

  if (error) {
    console.error(error);
    return json(500, { error: "Couldn't update builder settings" });
  }

  await invalidate("builders:list:");
  return json(200, {
    profile: {
      id: data.id,
      rbx_username: data.rbx_username,
      rbx_avatar_url: data.rbx_avatar_url,
      builder_avatar_url: data.builder_avatar_url || null,
      is_builder: data.is_builder,
      builder_bio: data.builder_bio,
      commission_status: data.commission_status,
      builder_themes: data.builder_themes,
      featured_registry_entry_id: data.featured_registry_entry_id,
    },
  });
}

export const handler = safeHandler(handlerImpl);
