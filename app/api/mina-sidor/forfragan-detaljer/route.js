import { NextResponse } from "next/server";
import { arUpplast, upphandlingForBolag } from "@/lib/inquiries";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/rateLimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Lämnar ut en förfrågans kontaktuppgifter (namn, e-post, roll, telefon) — men bara
// om den inloggade användaren är verifierad admin för mottagande bolag OCH
// förfrågan är upplåst (betald med krediter, eller accepterad före krediterna). Företagsnamn och ort syns
// redan innan dess i den vanliga listan, det är bara kontaktvägen som är låst.
export async function POST(request) {
  const limited = await rateLimit(request, "forfragan-detaljer", 30, 3600);
  if (limited) return limited;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Inte inloggad." }, { status: 401 });
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Ogiltig förfrågan." }, { status: 400 });
  }

  const { recipientId } = body;
  if (typeof recipientId !== "string" || !recipientId) {
    return NextResponse.json({ error: "Ogiltig förfrågan." }, { status: 400 });
  }

  // Service role: bolagen har inte längre select på inquiries
  // (migration_forfragan_sekretess.sql). Kontrollerna nedan — verifierad admin
  // för mottagande bolag, och status = accepted — avgör fortfarande om något
  // lämnas ut, och de körs innan svaret skickas.
  const { data: recipient } = await createAdminClient()
    .from("inquiry_recipients")
    .select(
      "company_id, inquiry_id, status, upplast_at, inquiries(moderation_status, requester_name, requester_email, " +
        "requester_role, requester_phone, requester_company, requester_city, requester_website)"
    )
    .eq("id", recipientId)
    .maybeSingle();

  // Modereringsgrinden låg i RLS-policyn på inquiry_recipients och gäller inte
  // servicerollen. En ogranskad förfrågan ska inte gå att låsa upp ens om någon
  // gissar rätt mottagar-id.
  if (!recipient || recipient.inquiries?.moderation_status !== "approved") {
    return NextResponse.json({ error: "Hittades inte." }, { status: 404 });
  }

  const { data: adminRow } = await supabase
    .from("company_admins")
    .select("verified")
    .eq("user_id", user.id)
    .eq("company_id", recipient.company_id)
    .maybeSingle();

  if (!adminRow?.verified) {
    return NextResponse.json({ error: "Inte behörig." }, { status: 403 });
  }

  if (!arUpplast(recipient)) {
    return NextResponse.json({ error: "Kontaktuppgifterna låses upp först när förfrågan accepterats." }, { status: 403 });
  }

  // En inbjudan från Upphandling har arbetsställen vars gatuadresser hölls inne
  // före accept (mapInquiryRow). Hämtas för sig: saknas kolumnen, för att
  // migration_upphandling_inbjudan.sql inte körts, ska kontaktuppgifterna ändå
  // komma fram.
  const { data: upp } = await createAdminClient()
    .from("inquiries")
    .select("upphandling")
    .eq("id", recipient.inquiry_id)
    .maybeSingle();

  // moderation_status hämtades bara för grinden ovan och hör inte hemma i svaret.
  const { moderation_status, ...kontaktuppgifter } = recipient.inquiries;
  return NextResponse.json(upp?.upphandling
      ? { ...kontaktuppgifter, upphandling: upphandlingForBolag(upp.upphandling, true, recipient.company_id) }
      : kontaktuppgifter);
}
