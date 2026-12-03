import { NextResponse } from "next/server";
import { getRequestUser } from "@/lib/auth-server";
import { getServiceSupabase } from "@/lib/supabase-admin";
import { READING_CHECK, cleanLiveEmail, type ReadingCheckResult } from "@/lib/reading-drills";
import { liveHash, requestAddress } from "@/lib/reading-live";

export const dynamic = "force-dynamic";

const PER_BROWSER_DAILY = 20;

/**
 * Saves a finished live reading check (/live/reading-check) under the email the visitor gave. No sign-in needed.
 * Uses the same table as the live drills, with exercise_id = the reading check's id and kind "reading-check".
 */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { email?: string; browserId?: string; result?: ReadingCheckResult };
  const email = cleanLiveEmail(body.email);
  const r = body.result;
  if (!email) return NextResponse.json({ error: "Please give a valid email address." }, { status: 400 });
  if (!r || typeof r !== "object" || r.check_id !== READING_CHECK.id) return NextResponse.json({ error: "Unknown reading check." }, { status: 400 });
  if (JSON.stringify(r).length > 60000) return NextResponse.json({ error: "The result is too large to save." }, { status: 400 });

  const db = getServiceSupabase();
  if (!db) return NextResponse.json({ error: "Saving is not set up yet." }, { status: 500 });

  const browserHash = liveHash(String(body.browserId || requestAddress(req)).slice(0, 80));
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const recent = await db
    .from("reading_live_attempts")
    .select("id", { count: "exact", head: true })
    .eq("browser_hash", browserHash)
    .gte("created_at", since);
  if (recent.error) return NextResponse.json({ error: "Saving is not set up yet." }, { status: 500 });
  if ((recent.count || 0) >= PER_BROWSER_DAILY) return NextResponse.json({ error: "Too many attempts saved from this browser today." }, { status: 429 });

  const n = (v: unknown) => Math.max(0, Math.round(Number(v) || 0));
  const user = await getRequestUser().catch(() => null);
  const { error } = await db.from("reading_live_attempts").insert({
    exercise_id: READING_CHECK.id,
    email,
    user_id: user?.id ?? null,
    browser_hash: browserHash,
    pct: 0,
    pot_pct: 0,
    marked_by: "self",
    live_call_id: null,
    attempt: {
      kind: "reading-check",
      check_id: READING_CHECK.id,
      wpm: n(r.wpm),
      read_sec: n(r.read_sec),
      absorb: n(r.absorb),
      absorb_n: n(r.absorb_n),
      missed: Array.isArray(r.missed) ? r.missed.map(n).slice(0, 20) : [],
      notes: n(r.notes),
      notes_detail: Array.isArray(r.notes_detail) ? r.notes_detail.slice(0, 200) : [],
      profile: String(r.profile || "").slice(0, 120),
    },
  });
  if (error) return NextResponse.json({ error: "Saving did not work this time." }, { status: 500 });
  return NextResponse.json({ ok: true });
}
