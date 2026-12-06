// PUT ?id=<listing_id>
// body: { title, description, value_amount, value_unit, bucks_invested,
//         themes, theme_note, looking_for, included_items, video_url, photos }
// -> { listing }
// Only the listing owner can update. house_id, listing_type, and is_cloned
// are intentionally NOT editable — changing them would invalidate existing
// offers which were made based on those facts.

import { supabaseAdmin, requireProfile, notify, json, safeHandler, ageCheckResponse } from "./_lib/supabase.js";
import { isYoungerPlayer, youngerPlayerTitle } from "./_lib/younger.js";
import { invalidate } from "./_lib/cache.js";
import { validateVideoUrl } from "./_lib/oembed.js";

const VALID_CATEGORIES = ["adopt_me_pets", "vehicles", "toys", "pet_wear", "stickers", "strollers", "foods"];
const VALID_UNITS = ["shark", "frost", "rp"];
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
  if (event.httpMethod !== "PUT") return json(405, { error: "Method not allowed" });

  const profile = await requireProfile(event);
  if (!profile) return json(401, { error: "Sign in required" });
  const ageBlock = ageCheckResponse(profile);
  if (ageBlock) return ageBlock;

  const listing_id = event.queryStringParameters?.id;
  if (!listing_id) return json(400, { error: "Missing listing id" });

  const db = supabaseAdmin();

  // Verify ownership and that listing is still active
  const { data: existing, error: fetchErr } = await db
    .from("listings")
    .select("id, profile_id, status, listing_type, category, house_id, photos, title, value_amount, value_unit, looking_for")
    .eq("id", listing_id)
    .maybeSingle();

  if (fetchErr || !existing) return json(404, { error: "Listing not found" });
  if (existing.profile_id !== profile.id) return json(403, { error: "Not your listing" });
  if (existing.status !== "active") return json(400, { error: "Only active listings can be edited" });

  const body = JSON.parse(event.body || "{}");
  const {
    title, description, value_amount, value_unit, bucks_invested,
    themes, theme_note, looking_for, included_items, video_url, photos, build_type,
  } = body;

  const VALID_BUILD_TYPES = ["original", "speedbuild", "cloned", "glitch", "glitch_original", "glitch_cloned"];
  const cleanBuildType = build_type && VALID_BUILD_TYPES.includes(build_type) ? build_type : undefined;

  // Validate
  // Younger players don't type: title from the house/category, text dropped.
  const younger = isYoungerPlayer(profile);
  const cleanTitle = younger
    ? (await youngerPlayerTitle(existing.category, existing.house_id, existing.listing_type)) || existing.title
    : String(title || "").trim();
  if (cleanTitle.length < 3 || cleanTitle.length > 120) {
    return json(400, { error: "Title must be 3–120 characters" });
  }

  const cleanPhotos = Array.isArray(photos) ? photos.filter((p) => typeof p === "string") : [];
  const existingPhotoCount = Array.isArray(existing.photos) ? existing.photos.length : 0;
  const minPhotos = Math.min(5, Math.max(1, existingPhotoCount));
  if (existing.listing_type !== "looking_for" && cleanPhotos.length < minPhotos) {
    return json(400, { error: `At least ${minPhotos} photo${minPhotos !== 1 ? "s" : ""} required` });
  }

  const cleanValueAmount = value_amount !== undefined && value_amount !== null && value_amount !== "" && !isNaN(Number(value_amount))
    ? Number(value_amount) : null;
  const cleanValueUnit = VALID_UNITS.includes(value_unit) ? value_unit : null;
  const cleanBucksInvested = bucks_invested !== undefined && !isNaN(Number(bucks_invested))
    ? Number(bucks_invested) : null;
  const cleanThemes = Array.isArray(themes) ? themes.filter((t) => VALID_THEMES.includes(t)) : [];
  const cleanThemeNote = younger ? null : String(theme_note || "").trim().slice(0, 200) || null;
  const cleanLookingFor = Array.isArray(looking_for)
    ? looking_for.filter((c) => VALID_CATEGORIES.includes(c)) : [];
  const cleanVideoUrl = !younger && video_url && /^https?:\/\//.test(String(video_url).trim())
    ? String(video_url).trim().slice(0, 500) : null;
  const videoErr = await validateVideoUrl(cleanVideoUrl);
  if (videoErr) return json(400, { error: videoErr });
  const cleanIncludedItems = Array.isArray(included_items)
    ? included_items.slice(0, 40).map((it) => ({
        category: it.category,
        id: it.id,
        name: it.name,
        image: it.image || null,
        qty: Math.max(1, parseInt(it.qty) || 1),
        ...(it.category === "adopt_me_pets" ? { variant: it.variant || "regular", potion: it.potion || "none" } : {}),
      })) : [];

  const { data: updated, error: updateErr } = await db
    .from("listings")
    .update({
      title: cleanTitle,
      description: younger ? null : String(description || "").trim().slice(0, 2000) || null,
      photos: cleanPhotos,
      value_amount: cleanValueAmount,
      value_unit: cleanValueUnit,
      bucks_invested: cleanBucksInvested,
      themes: cleanThemes,
      theme_note: cleanThemeNote,
      looking_for: cleanLookingFor,
      included_items: cleanIncludedItems,
      video_url: cleanVideoUrl,
      ...(cleanBuildType !== undefined ? { build_type: cleanBuildType, is_cloned: cleanBuildType === "cloned" || cleanBuildType === "glitch_cloned" } : {}),
      updated_at: new Date().toISOString(),
    })
    .eq("id", listing_id)
    .select()
    .maybeSingle();

  if (updateErr) {
    console.error("listings-update error:", JSON.stringify(updateErr));
    return json(500, { error: "Couldn't save changes: " + (updateErr.message || updateErr.code || JSON.stringify(updateErr)) });
  }

  await invalidate("listings:list:");
  await notifyWatchersOfMaterialChange(db, existing, {
    value_amount: cleanValueAmount,
    value_unit: cleanValueUnit,
    looking_for: cleanLookingFor,
    title: cleanTitle,
  });
  return json(200, { listing: updated });
}

// How long to wait before telling the same person about the same listing
// again. A real price drop next month is worth knowing about; an owner
// nudging the value five times in an afternoon is not five notifications.
const EDIT_NOTICE_COOLDOWN_HOURS = 24;
const EDIT_NOTICE_TYPE = "saved_listing_changed";
const UNIT_LABELS = { shark: "Shark", frost: "Frost", rp: "Ride Pot" };

function describeValue(amount, unit) {
  if (amount === null || amount === undefined) return null;
  const label = UNIT_LABELS[unit] || unit || "";
  return `${amount}${label ? " " + label : ""}`;
}

function sameSet(a, b) {
  const sa = new Set(a || []), sb = new Set(b || []);
  if (sa.size !== sb.size) return false;
  for (const v of sa) if (!sb.has(v)) return false;
  return true;
}

// Only the edits a watcher would act on. Photos, description, themes and
// video all change the listing without changing the deal, so they stay
// silent — a notification for every cosmetic tweak trains people to ignore
// the bell, which costs more than the notification is worth.
async function notifyWatchersOfMaterialChange(db, before, after) {
  try {
    const valueBefore = describeValue(before.value_amount, before.value_unit);
    const valueAfter = describeValue(after.value_amount, after.value_unit);
    const valueChanged = valueBefore !== valueAfter;
    const wantsChanged = !sameSet(before.looking_for, after.looking_for);
    if (!valueChanged && !wantsChanged) return;

    const title = after.title || before.title || "A house you saved";
    const link = `listings/listing.html?id=${before.id}`;

    let message;
    if (valueChanged && valueAfter && valueBefore) {
      message = `"${title}", a house you saved, changed its asking value from ${valueBefore} to ${valueAfter}.`;
    } else if (valueChanged && valueAfter) {
      message = `"${title}", a house you saved, now lists an asking value of ${valueAfter}.`;
    } else if (valueChanged) {
      message = `"${title}", a house you saved, removed its asking value.`;
    } else {
      message = `"${title}", a house you saved, changed what it's looking for.`;
    }

    const { data: watchers } = await db
      .from("listing_saves")
      .select("profile_id")
      .eq("listing_id", before.id)
      .limit(200);
    if (!watchers?.length) return;

    // Same suppression shape as trade-confirm-reminders: ask the
    // notifications table what has already gone out, rather than keeping
    // state anywhere else.
    const cutoff = new Date(Date.now() - EDIT_NOTICE_COOLDOWN_HOURS * 3600000).toISOString();
    const { data: recent } = await db
      .from("notifications")
      .select("profile_id")
      .eq("type", EDIT_NOTICE_TYPE)
      .eq("link", link)
      .filter("created_at", ">=", cutoff);
    const recentlyTold = new Set((recent || []).map((n) => n.profile_id));

    for (const w of watchers) {
      // The owner is editing their own listing; they know.
      if (w.profile_id === before.profile_id) continue;
      if (recentlyTold.has(w.profile_id)) continue;
      recentlyTold.add(w.profile_id);
      await notify(db, w.profile_id, EDIT_NOTICE_TYPE, message, link);
    }
  } catch (err) {
    // An edit must never fail because a notification did.
    console.error("[listings-update] watcher notifications failed (non-fatal):", err.message || err);
  }
}

export const handler = safeHandler(handlerImpl);
