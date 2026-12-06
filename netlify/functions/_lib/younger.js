// Younger players (under 13): restricted mode instead of no account.
//
// Someone who gives an under-13 birthday (sign-up, or the one-time question
// for older accounts) keeps a working account with profiles.younger_player =
// true. They can list and trade with the pickers, photos and preset chat, but
// nothing they type reaches other players: listing and registry titles are
// filled in from the house or category, descriptions, theme notes, video
// links and offer messages are dropped, and the free-text features
// (builder profile, commissions, data team, guides, disputes) are refused.
// Free text is where kids share Discord tags, real names and schools, so
// taking it away keeps what the site collects from them to the minimum.
// See migration-034.

import { json } from "./supabase.js";
import { CATEGORY_LABELS } from "./build-categories.js";

const SITE_URL = (process.env.URL || "https://adoptmehousetrading.com").replace(/\/$/, "");

export const YOUNGER_PLAYER_NOTE =
  "Players under 13 can list, trade and use trade chat, but can't type their own text on the site. That keeps personal info off it.";

export function isYoungerPlayer(profile) {
  return Boolean(profile?.younger_player);
}

// For endpoints that are all free text: refuse outright.
export function youngerPlayerBlock(profile) {
  if (!isYoungerPlayer(profile)) return null;
  return json(403, {
    error: "This part of the site isn't available for players under 13.",
    code: "younger_player",
  });
}

// House names from the public houses.json, cached per function instance.
// Same source discord-post-listings.js uses.
let houseNamesPromise = null;
function loadHouseNames() {
  if (!houseNamesPromise) {
    houseNamesPromise = fetch(`${SITE_URL}/data/houses.json`)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((data) => {
        const houses = Array.isArray(data) ? data : data.houses || [];
        return Object.fromEntries(houses.map((h) => [h.id, h.name]));
      })
      .catch((err) => {
        houseNamesPromise = null; // try again next time
        throw err;
      });
  }
  return houseNamesPromise;
}

// The title a younger player's listing or registry entry gets. Houses must
// be a real house from houses.json (so the id can't carry typed text);
// returns null if it isn't, and the caller refuses.
export async function youngerPlayerTitle(category, houseId, listingType) {
  let base;
  if ((category || "house") === "house") {
    const names = await loadHouseNames();
    base = names[houseId];
    if (!base) return null;
  } else {
    base = CATEGORY_LABELS[category] || "Build";
  }
  return listingType === "looking_for" ? `Looking for: ${base}` : base;
}

// Younger players don't type a display name, and their Roblox username is
// private until a trade is accepted, so they get a random one ("Trader48213").
export async function youngerPlayerDisplayName(db) {
  for (let i = 0; i < 8; i++) {
    const name = `Trader${Math.floor(10000 + Math.random() * 90000)}`;
    const { data } = await db.from("profiles").select("id").eq("display_name", name).maybeSingle();
    if (!data) return name;
  }
  return `Trader${Date.now().toString().slice(-8)}`;
}
