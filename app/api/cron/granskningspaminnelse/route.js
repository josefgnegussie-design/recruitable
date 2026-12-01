import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendGranskningspaminnelse } from "@/lib/email";
import { arbetsdagarSedan, granskningForsenad } from "@/lib/arbetsdagar";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Påminner Recruitables granskare om kontoansökningar som väntat längre än
// de en till två arbetsdagar registreringen lovar. Körs vardagsmorgnar (se
// vercel.json). Ett samlat mejl till samma adresser som får "Ny kontoansökan",
// och inget alls när inget väntat för länge.
//
// En ansökan påminns om varje vardag tills den är avgjord. Ingen markör
// behövs: det som står kvar i kön är det som inte är gjort.
export async function GET(request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    console.error("CRON_SECRET saknas — granskningspåminnelsen vägrar köra oskyddad.");
    return NextResponse.json({ error: "Saknar konfiguration." }, { status: 500 });
  }
  if (request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Obehörig." }, { status: 401 });
  }

  // Samma urval som granskningskön: det som väntar på en människa. Automatiska
  // övertaganden som väntar på att någon bekräftar sitt mejl hör inte hit.
  const { data: ansokningar, error } = await createAdminClient()
    .from("company_admins")
    .select("id, created_at, claimed_company_id, claimed_company_name")
    .eq("verified", false)
    .eq("auto_godkann", false)
    .is("company_id", null)
    .order("created_at", { ascending: true });

  if (error) {
    console.error("Kunde inte läsa kontoansökningarna:", JSON.stringify(error));
    return NextResponse.json({ error: "Kunde inte läsa kontoansökningarna." }, { status: 500 });
  }

  const nu = new Date();
  const forsenade = (ansokningar ?? [])
    .filter((a) => a.created_at && granskningForsenad(a.created_at, nu))
    .map((a) => ({
      companyName: a.claimed_company_name || "Okänt bolag",
      arbetsdagar: arbetsdagarSedan(a.created_at, nu),
      inskickad: new Date(a.created_at).toLocaleDateString("sv-SE", { timeZone: "Europe/Stockholm" }),
      nyttBolag: !a.claimed_company_id,
    }));

  if (!forsenade.length) return NextResponse.json({ forsenade: 0 });

  await sendGranskningspaminnelse(forsenade);
  return NextResponse.json({ forsenade: forsenade.length });
}
