import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Bokför krediter som gått ut. Saldot räknar redan bort utgångna krediter av
// sig själv; det här jobbet skriver händelsen, så att historiken visar vad som
// försvann och bokföringen får värdet av köpta krediter som blir intäkt vid
// utgången. Körs dagligen av Vercel Cron, se vercel.json.
export async function GET(request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    console.error("CRON_SECRET saknas — kreditutgången vägrar köra oskyddad.");
    return NextResponse.json({ error: "Saknar konfiguration." }, { status: 500 });
  }
  if (request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Obehörig." }, { status: 401 });
  }

  const { data: antal, error } = await createAdminClient().rpc("kredit_forfall");
  if (error) {
    console.error("Kunde inte bokföra utgångna krediter:", JSON.stringify(error));
    return NextResponse.json({ error: "Kunde inte bokföra utgångna krediter." }, { status: 500 });
  }

  return NextResponse.json({ utgangnaPoster: antal ?? 0 });
}
