import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isPlatformAdmin } from "@/lib/platformAdmin";
import { OMRADEN, harNyckel, korOmgang } from "@/lib/yrkesomradesGranskning";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const ATGARDER = ["godkann", "avvisa", "kor"];

// Beslut om AI-agentens förslag på yrkesområden, och knappen som kör en omgång
// direkt i stället för att vänta på natten.
//
// Godkänns ett förslag skrivs de valda områdena till bolaget. Var bolagets
// områden själva angivna förblir de det (klassificering_harledd ändras inte),
// eftersom en människa nu har tagit ställning till dem. Var de härledda förblir
// de härledda.
export async function POST(request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user || !isPlatformAdmin(user.email)) {
    return NextResponse.json({ error: "Inte behörig." }, { status: 403 });
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Ogiltig förfrågan." }, { status: 400 });
  }

  const { forslagId, atgard, omraden } = body;
  if (!ATGARDER.includes(atgard)) {
    return NextResponse.json({ error: "Ogiltig förfrågan." }, { status: 400 });
  }

  const admin = createAdminClient();

  if (atgard === "kor") {
    if (!harNyckel()) {
      return NextResponse.json({ error: "ANTHROPIC_API_KEY saknas i miljön." }, { status: 500 });
    }
    try {
      return NextResponse.json(await korOmgang(admin));
    } catch (e) {
      console.error("Granskningsomgången misslyckades:", e?.message);
      return NextResponse.json({ error: "Omgången misslyckades. Försök igen." }, { status: 500 });
    }
  }

  if (!Number.isInteger(forslagId)) {
    return NextResponse.json({ error: "Ogiltig förfrågan." }, { status: 400 });
  }

  const { data: forslag } = await admin
    .from("yrkesomrade_forslag")
    .select("id, company_id, status")
    .eq("id", forslagId)
    .maybeSingle();

  if (!forslag || forslag.status !== "ny") {
    return NextResponse.json({ error: "Förslaget är redan avgjort." }, { status: 409 });
  }

  const nu = new Date().toISOString();

  if (atgard === "godkann") {
    // Granskaren kan ha justerat områdena innan godkännandet.
    if (!Array.isArray(omraden) || !omraden.every((o) => OMRADEN.includes(o))) {
      return NextResponse.json({ error: "Ogiltiga yrkesområden." }, { status: 400 });
    }
    const valda = [...new Set(omraden)];
    const { error } = await admin
      .from("companies")
      .update({ focus: valda, updated_at: nu })
      .eq("id", forslag.company_id);
    if (error) {
      console.error("Kunde inte skriva yrkesområden:", JSON.stringify(error));
      return NextResponse.json({ error: "Kunde inte spara. Försök igen." }, { status: 500 });
    }
    await admin
      .from("yrkesomrade_forslag")
      .update({ status: "godkand", forslag: valda, beslutad_at: nu, beslutad_av: user.email })
      .eq("id", forslagId);
    return NextResponse.json({ ok: true });
  }

  await admin
    .from("yrkesomrade_forslag")
    .update({ status: "avvisad", beslutad_at: nu, beslutad_av: user.email })
    .eq("id", forslagId);
  return NextResponse.json({ ok: true });
}
