// POST, Authorization: Bearer <token>
// body: { category, house_id, title, description, photos: [url], looking_for: [category] }
//
// category: house (default) | plushie | furniture | wall_art. house_id is
// required for houses and ignored for everything else.
// -> { listing }

import {  supabaseAdmin, requireProfile, json, safeHandler, ageCheckResponse } from "./_lib/supabase.js";
import { isYoungerPlayer, youngerPlayerTitle } from "./_lib/younger.js";
import { invalidate } from "./_lib/cache.js";
import { validateVideoUrl } from "./_lib/oembed.js";
import { cleanCategory } from "./_lib/build-categories.js";

const VALID_CATEGORIES = [
  "adopt_me_pets",
  "vehicles",
  "toys",
  "pet_wear",
  "stickers",
  "strollers",
  "foods",
];

const VALID_LISTING_TYPES = ["house_trade", "looking_for"];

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
    return json(401, { error: "Create a profile first" });
  }
  const ageBlock = ageCheckResponse(profile);
  if (ageBlock) return ageBlock;

  let body;
  try {
    body = JSON.parse(event.body || "{}");
  } catch {
    return json(400, { error: "Invalid JSON body" });
  }

  const {
    category,
    listing_type,
    house_id,
    title,
    description,
    photos,
    video_url,
    looking_for,
    included_items,
    is_cloned,
    build_type,
    value_amount,
    value_unit,
    bucks_invested,
    themes,
    theme_note,
  } = body;

  const cleanType = VALID_LISTING_TYPES.includes(listing_type) ? listing_type : "house_trade";
  const cleanCat = cleanCategory(category);
  const isHouse = cleanCat === "house";
  const cleanHouseId = isHouse ? house_id : null;

  if (isHouse && !house_id) {
    return json(400, { error: "house_id is required" });
  }
  // Younger players don't type a title; it comes from the house or category.
  const younger = isYoungerPlayer(profile);
  const finalTitle = younger ? await youngerPlayerTitle(cleanCat, cleanHouseId, cleanType) : title;
  if (!finalTitle) {
    return json(400, { error: younger ? "Pick a house from the list" : "title is required" });
  }

  const cleanLookingFor = Array.isArray(looking_for)
    ? looking_for.filter((c) => VALID_CATEGORIES.includes(c))
    : [];

  const cleanPhotos = Array.isArray(photos) ? photos.filter((p) => typeof p === "string") : [];

  // A "looking_for" post doesn't have a house to photograph — the minimum
  // only applies where a real house/example build is actually being shown.
  // A plushie or a wall piece can be shown in one shot; a house can't.
  const minPhotos = isHouse ? 3 : 1;
  if (cleanType !== "looking_for" && cleanPhotos.length < minPhotos) {
    return json(400, { error: minPhotos === 1 ? "At least 1 photo is required" : `At least ${minPhotos} photos are required` });
  }

  const cleanVideoUrl = !younger && video_url && /^https?:\/\//.test(video_url) ? String(video_url).slice(0, 500) : null;
  const videoErr = await validateVideoUrl(cleanVideoUrl);
  if (videoErr) return json(400, { error: videoErr });

  const cleanIncludedItems = Array.isArray(included_items)
    ? included_items.slice(0, 40).map((it) => ({
        category: String(it.category || ""),
        id: String(it.id || ""),
        name: String(it.name || ""),
        image: String(it.image || ""),
        qty: Math.min(20, Math.max(1, Number(it.qty) || 1)),
        ...(it.category === "adopt_me_pets"
          ? {
              variant: ["regular", "neon", "mega_neon"].includes(it.variant) ? it.variant : "regular",
              potion: ["none", "ride", "fly", "fly_ride"].includes(it.potion) ? it.potion : "none",
            }
          : {}),
      }))
    : [];

  // build_type: 3-way originality claim. is_cloned (boolean) kept for backward compat.
  const VALID_BUILD_TYPES = ["original", "speedbuild", "cloned", "glitch", "glitch_original", "glitch_cloned"];
  const cleanBuildType = cleanType === "house_trade" && VALID_BUILD_TYPES.includes(build_type)
    ? build_type
    : null;
  // is_cloned: kept for backward compat — derive from build_type if provided.
  // is_cloned only makes sense for an actual house being traded — a
  // "looking_for" post isn't claiming a build is theirs.
  const cleanIsCloned = cleanType === "house_trade" && typeof is_cloned === "boolean" ? is_cloned : null;

  const cleanValueAmount =
    value_amount !== undefined && value_amount !== null && value_amount !== "" && !isNaN(Number(value_amount))
      ? Number(value_amount)
      : null;
  const cleanValueUnit = ["shark", "frost", "rp"].includes(value_unit) ? value_unit : null;

  const cleanBucksInvested =
    bucks_invested !== undefined && bucks_invested !== null && bucks_invested !== "" && !isNaN(Number(bucks_invested))
      ? Number(bucks_invested)
      : null;

  const cleanThemes = Array.isArray(themes) ? themes.filter((t) => VALID_THEMES.includes(t)) : [];
  const cleanThemeNote = !younger && theme_note ? String(theme_note).slice(0, 100) : null;

  const db = supabaseAdmin();

  // Prevent duplicate active listings: same user + same house + same listing
  // type. Houses only: someone can reasonably have several plushies up at
  // once, and there's no house to compare them by.
  if (isHouse) {
    const { data: existing } = await db
      .from("listings")
      .select("id")
      .eq("profile_id", profile.id)
      .eq("house_id", house_id)
      .eq("listing_type", cleanType)
      .eq("status", "active")
      .limit(1);

    if (existing?.length) {
      return json(409, { error: "You already have an active listing for this house. Edit or remove it before posting a new one." });
    }
  }

  const { data, error } = await db
    .from("listings")
    .insert({
      profile_id: profile.id,
      listing_type: cleanType,
      category: cleanCat,
      house_id: cleanHouseId,
      is_cloned: cleanIsCloned,
      build_type: cleanBuildType,
      value_amount: cleanValueAmount,
      value_unit: cleanValueAmount !== null ? cleanValueUnit : null,
      bucks_invested: cleanBucksInvested,
      included_items: cleanIncludedItems,
      themes: cleanThemes,
      theme_note: cleanThemeNote,
      title: String(finalTitle).slice(0, 120),
      description: !younger && description ? String(description).slice(0, 2000) : null,
      photos: cleanPhotos,
      video_url: cleanVideoUrl,
      looking_for: cleanLookingFor,
    })
    .select()
    .single();

  if (error) {
    console.error(error);
    return json(500, { error: `Couldn't create listing: ${error.message || JSON.stringify(error)}` });
  }

  await invalidate("listings:list:");
  return json(200, { listing: data });
}

export const handler = safeHandler(handlerImpl);
