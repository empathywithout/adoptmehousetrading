// Admin review of player reports (listings, builder profiles, registry entries).
//
// GET  ?all=1 optional            -> { reports: [...] }  open only by default
// POST { report_id, action, remove } -> { ok: true, resolved: n }
//   action: "actioned" | "dismissed"
//   remove: true also takes the target down, using the same soft-delete the
//           owner would: listing -> status 'removed' (pending offers declined),
//           registry entry -> status 'removed', builder -> is_builder=false
//           (hidden from Find a Builder; the account and bio stay). Every
//           other open report on the same target is resolved with it.
//
// Targets are fetched with separate queries, not embeds: reports now has FKs
// to listings, profiles and build_registry, and separate lookups can't hit
// the ambiguous-embedding problem.
//
// Each report also carries owner_reports: how many reports in the fetched
// window point at content owned by the same profile, the repeat-abuse signal.

import { supabaseAdmin, requireAdmin, json, safeHandler } from "./_lib/supabase.js";
import { invalidate } from "./_lib/cache.js";

const MAX_REPORTS = 500;

function firstPhoto(photos) {
  return Array.isArray(photos) && photos.length ? photos[0] : null;
}

async function listReports(db, all) {
  let q = db
    .from("reports")
    .select("id, listing_id, builder_profile_id, registry_entry_id, reason, details, status, resolved_at, created_at")
    .order("created_at", { ascending: false })
    .limit(MAX_REPORTS);
  if (!all) q = q.eq("status", "open");
  const { data: reports, error } = await q;
  if (error) {
    console.error("[admin-reports] list failed:", JSON.stringify(error));
    return { error: "Couldn't load reports. Has migration-032-reports-moderation.sql been run?" };
  }

  const ids = (field) => [...new Set(reports.map((r) => r[field]).filter(Boolean))];
  const listingIds = ids("listing_id");
  const builderIds = ids("builder_profile_id");
  const registryIds = ids("registry_entry_id");

  const [listingsRes, buildersRes, registryRes] = await Promise.all([
    listingIds.length
      ? db.from("listings").select("id, title, status, house_id, profile_id, photos").in("id", listingIds)
      : { data: [] },
    builderIds.length
      ? db.from("profiles").select("id, display_name, builder_bio, is_builder, rbx_avatar_url").in("id", builderIds)
      : { data: [] },
    registryIds.length
      ? db.from("build_registry").select("id, title, status, profile_id, photos").in("id", registryIds)
      : { data: [] },
  ]);
  const byId = (rows) => Object.fromEntries((rows || []).map((r) => [r.id, r]));
  const listings = byId(listingsRes.data);
  const builders = byId(buildersRes.data);
  const registry = byId(registryRes.data);

  const ownerIds = [...new Set([
    ...Object.values(listings).map((l) => l.profile_id),
    ...Object.values(registry).map((e) => e.profile_id),
  ].filter((id) => id && !builders[id]))];
  const { data: owners } = ownerIds.length
    ? await db.from("profiles").select("id, display_name").in("id", ownerIds)
    : { data: [] };
  const ownerName = Object.fromEntries((owners || []).map((o) => [o.id, o.display_name]));
  for (const b of Object.values(builders)) ownerName[b.id] = b.display_name;

  const shaped = reports.map((r) => {
    let target;
    if (r.listing_id) {
      const l = listings[r.listing_id];
      target = {
        type: "listing", id: r.listing_id, owner_id: l?.profile_id || null,
        title: l?.title || "(listing deleted)", status: l?.status || null,
        photo: firstPhoto(l?.photos), url: `/listings/listing.html?id=${r.listing_id}`,
      };
    } else if (r.builder_profile_id) {
      const b = builders[r.builder_profile_id];
      target = {
        type: "builder", id: r.builder_profile_id, owner_id: r.builder_profile_id,
        title: b?.display_name || "(profile deleted)", status: b ? (b.is_builder ? "listed" : "hidden") : null,
        photo: b?.rbx_avatar_url || null, excerpt: (b?.builder_bio || "").slice(0, 400),
        url: `/commissions/builder.html?id=${r.builder_profile_id}`,
      };
    } else {
      const e = registry[r.registry_entry_id];
      target = {
        type: "registry", id: r.registry_entry_id, owner_id: e?.profile_id || null,
        title: e?.title || "(entry deleted)", status: e?.status || null,
        photo: firstPhoto(e?.photos), url: `/registry/entry.html?id=${r.registry_entry_id}`,
      };
    }
    target.owner_name = target.owner_id ? ownerName[target.owner_id] || null : null;
    return { ...r, target };
  });

  const perOwner = {};
  for (const r of shaped) if (r.target.owner_id) perOwner[r.target.owner_id] = (perOwner[r.target.owner_id] || 0) + 1;
  for (const r of shaped) r.owner_reports = r.target.owner_id ? perOwner[r.target.owner_id] : 0;

  return { reports: shaped };
}

async function removeTarget(db, report) {
  if (report.listing_id) {
    const { error } = await db.from("listings").update({ status: "removed" }).eq("id", report.listing_id).neq("status", "removed");
    if (error) return error;
    await db.from("offers").update({ status: "declined" }).eq("listing_id", report.listing_id).eq("status", "pending");
    await invalidate("listings:list:");
  } else if (report.registry_entry_id) {
    const { error } = await db.from("build_registry").update({ status: "removed" }).eq("id", report.registry_entry_id).neq("status", "removed");
    if (error) return error;
    await invalidate("registry:list:");
  } else if (report.builder_profile_id) {
    const { error } = await db.from("profiles").update({ is_builder: false }).eq("id", report.builder_profile_id);
    if (error) return error;
    await invalidate("builders:list:");
  }
  return null;
}

async function handlerImpl(event) {
  if (!requireAdmin(event)) {
    return json(401, { error: "Incorrect admin password" });
  }
  const db = supabaseAdmin();

  if (event.httpMethod === "GET") {
    const all = event.queryStringParameters?.all === "1";
    const result = await listReports(db, all);
    return json(result.error ? 500 : 200, result);
  }

  if (event.httpMethod !== "POST") {
    return json(405, { error: "Method not allowed" });
  }

  let body;
  try {
    body = JSON.parse(event.body || "{}");
  } catch {
    return json(400, { error: "Invalid JSON body" });
  }
  const { report_id, action, remove } = body;
  if (!report_id || !["actioned", "dismissed"].includes(action)) {
    return json(400, { error: "report_id and action ('actioned' or 'dismissed') are required" });
  }

  const { data: report } = await db
    .from("reports")
    .select("id, listing_id, builder_profile_id, registry_entry_id, status")
    .eq("id", report_id)
    .maybeSingle();
  if (!report) return json(404, { error: "Report not found" });

  if (remove && action === "actioned") {
    const err = await removeTarget(db, report);
    if (err) {
      console.error("[admin-reports] remove failed:", JSON.stringify(err));
      return json(500, { error: "Couldn't take the content down" });
    }
  }

  // Resolve this report and every other open one on the same target.
  const targetField = ["listing_id", "builder_profile_id", "registry_entry_id"].find((f) => report[f]);
  const { data: resolved, error: updErr } = await db
    .from("reports")
    .update({ status: action, resolved_at: new Date().toISOString() })
    .eq(targetField, report[targetField])
    .eq("status", "open")
    .select("id");
  if (updErr) {
    console.error("[admin-reports] resolve failed:", JSON.stringify(updErr));
    return json(500, { error: "Couldn't update the report" });
  }

  return json(200, { ok: true, resolved: (resolved || []).length });
}

export const handler = safeHandler(handlerImpl);
