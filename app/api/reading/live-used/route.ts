import { NextResponse } from "next/server";
import { getRequestUser, isStaffUser } from "@/lib/auth-server";
import { getServiceSupabase } from "@/lib/supabase-admin";
import { cleanLiveEmail, getLiveExercise } from "@/lib/reading-drills";

export const dynamic = "force-dynamic";

/**
 * One attempt per email on a live link: has this email already saved an attempt at this exercise?
 * Coaches signed in are never blocked, so Yvonne can test a link as often as she likes.
 */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { email?: string; exerciseId?: string };
  const email = cleanLiveEmail(body.email);
  const ex = getLiveExercise(String(body.exerciseId || ""));
  if (!email || !ex) return NextResponse.json({ used: false });
  const user = await getRequestUser().catch(() => null);
  if (isStaffUser(user)) return NextResponse.json({ used: false });
  const db = getServiceSupabase();
  if (!db) return NextResponse.json({ used: false });
  const { count, error } = await db
    .from("reading_live_attempts")
    .select("id", { count: "exact", head: true })
    .eq("exercise_id", ex.id)
    .eq("email", email);
  if (error) return NextResponse.json({ used: false });
  return NextResponse.json({ used: (count || 0) > 0 });
}
