import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/rateLimit";
import { profilKolumner, tolkaProfil } from "@/lib/profilUppgifter";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Enda vägen in för allt bolaget skriver om sig självt. Undersökningarna låg
// tidigare i /api/profil/spara bakom premium — de flyttade hit när profilen
// blev gratis, så att ett sparat formulär är en skrivning och inte två.
//
// Kontrollerna bor i lib/profilUppgifter.js, som även utkastet under
// granskningen använder.

// Uppgifter bolaget själv svarar för. De objektiva fälten — namn, org.nummer,
// adress, omsättning, antal anställda, grundat år — går medvetet inte att ändra
// här. De kommer från Bolagsverket och årsredovisningar, och är hela skälet att
// lita på registret. Kunde ett bolag skriva om sin egen omsättning vore sajten
// inte längre opartisk.
export async function POST(request) {
  const limited = await rateLimit(request, "profil-grunduppgifter", 60, 3600);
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

  const { companyId } = body;
  if (!Number.isInteger(companyId)) {
    return NextResponse.json({ error: "Ofullständig eller ogiltig förfrågan." }, { status: 400 });
  }

  const tolkat = tolkaProfil(body);
  if (tolkat.fel) return NextResponse.json({ error: tolkat.fel }, { status: 400 });

  const { data: adminRow } = await supabase
    .from("company_admins")
    .select("verified")
    .eq("user_id", user.id)
    .eq("company_id", companyId)
    .maybeSingle();

  if (!adminRow?.verified) {
    return NextResponse.json({ error: "Inte behörig." }, { status: 403 });
  }

  // Bolagets tidigare egna tal läses först, så att ett datum bara sätts om när
  // uppgiften faktiskt ändrats. Den som sparar profilen utan att röra siffrorna
  // ska inte få dem omdaterade — datumet skulle då ljuga om när uppgiften
  // senast stämde.
  const { data: fore } = await supabase
    .from("companies")
    .select("company_key_figures")
    .eq("id", companyId)
    .maybeSingle();

  const { error } = await supabase
    .from("companies")
    .update(profilKolumner(tolkat.uppgifter, fore?.company_key_figures))
    .eq("id", companyId);

  if (error) {
    console.error("Kunde inte spara grunduppgifter:", JSON.stringify(error));
    // Saknad kolumn betyder att en migration inte körts mot den här databasen.
    // Det har hänt förut och märktes då bara som att sparandet "inte fungerade" —
    // därför sägs det rakt ut i stället för att gömmas bakom ett allmänt fel.
    if (error.code === "42703" || error.code === "PGRST204") {
      return NextResponse.json(
        { error: "Databasen saknar ett fält som formuläret sparar. Kör migrationerna i supabase/." },
        { status: 500 }
      );
    }
    return NextResponse.json({ error: "Kunde inte spara. Försök igen." }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
