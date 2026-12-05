// GET ?house_id=&include_test=1
// -> { trades: [...] } — corroborated trades only, newest first
//
// Trades made by the admin stress/smoke test accounts are hidden unless
// include_test=1 is passed (the stress test passes it to find its own
// trade). Those tests remove their listing afterwards but the corroborated
// trade row stays, so without this a "Stress Test House" trade lands at the
// top of the public Recent Trades page after every run.

import { supabaseAdmin, json, publicJson, safeHandler } from "./_lib/supabase.js";
import { isTestRow } from "./_lib/testdata.js";

async function handlerImpl(event) {
  if (event.httpMethod !== "GET") return json(405, { error: "Method not allowed" });

  const db = supabaseAdmin();
  const houseId = event.queryStringParameters?.house_id;
  const includeTest = event.queryStringParameters?.include_test === "1";

  // Fetch corroborated trades
  const { data: trades, error } = await db
    .from("completed_trades")
    .select("id, created_at, listing_id, offer_id, status")
    .eq("status", "corroborated")
    .order("created_at", { ascending: false })
    .limit(500);

  if (error) { console.error(error); return json(500, { error: "Couldn't load trades" }); }
  if (!trades?.length) return publicJson(200, { trades: [] }, 60);

  // Fetch listings
  const listingIds = [...new Set(trades.map(t => t.listing_id))];
  const { data: listings } = await db
    .from("listings")
    .select("id, category, house_id, title, value_amount, value_unit, is_cloned, build_type, profile_id, photos")
    .in("id", listingIds);

  const listingMap = {};
  for (const l of listings || []) listingMap[l.id] = l;

  // Recent Trades and the house pages are house values, so trades of
  // plushies, furniture and wall art (migration-031) are left out. Rows from
  // before categories existed have no category and are houses.
  const isHouseTrade = (t) => (listingMap[t.listing_id]?.category || "house") === "house";

  // Filter by house_id if provided
  const filtered = (houseId
    ? trades.filter(t => listingMap[t.listing_id]?.house_id === houseId)
    : trades).filter(isHouseTrade);

  if (!filtered.length) return publicJson(200, { trades: [] }, 60);

  // Fetch offers
  const offerIds = [...new Set(filtered.map(t => t.offer_id))];
  const { data: offers } = await db
    .from("offers")
    .select("id, items, offering_profile_id")
    .in("id", offerIds);

  const offerMap = {};
  for (const o of offers || []) offerMap[o.id] = o;

  // Fetch all profiles
  const listerIds = [...new Set(Object.values(listingMap).map(l => l.profile_id))];
  const offererIds = [...new Set((offers || []).map(o => o.offering_profile_id))];
  const allProfileIds = [...new Set([...listerIds, ...offererIds])];

  const { data: profiles } = await db
    .from("profiles")
    .select("id, display_name, rbx_avatar_url")
    .in("id", allProfileIds);

  const profileMap = {};
  for (const p of profiles || []) profileMap[p.id] = p;

  const isTest = (listing, offer) =>
    isTestRow({
      title: listing.title,
      names: [
        profileMap[listing.profile_id]?.display_name,
        profileMap[offer.offering_profile_id]?.display_name,
      ],
    });

  const result = filtered
    .filter(t => includeTest || !isTest(listingMap[t.listing_id] || {}, offerMap[t.offer_id] || {}))
    .map(t => {
    const listing = listingMap[t.listing_id] || {};
    const offer = offerMap[t.offer_id] || {};
    return {
      id: t.id,
      created_at: t.created_at,
      listing_id: t.listing_id,
      listings: {
        ...listing,
        profiles: profileMap[listing.profile_id] || null,
      },
      offers: {
        ...offer,
        profiles: profileMap[offer.offering_profile_id] || null,
      },
    };
  });

  return publicJson(200, { trades: result }, 60);
}

export const handler = safeHandler(handlerImpl);
