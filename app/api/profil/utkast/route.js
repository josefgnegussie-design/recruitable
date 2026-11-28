import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/rateLimit";
import { tolkaProfil } from "@/lib/profilUppgifter";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Profilen som den sökande fyller i medan ansökan granskas. Samma kontroller
// som bolagets egen profil, men den sparas på ansökan och syns inte publikt
// förrän ansökan godkänts. Se supabase/migration_profilutkast.sql.
const FALT = [
  "vision",
  "description",
  "focus",
  "services",
  "recruitingRoles",
  "link",
  "contact",
  "ka",
  "iso",
  "logo",
  "slideshow",
  "addresses",
  "surveys",
  "revenue",
  "revenueYear",
  "employees",
  "employeesYear",
];

export async function POST(request) {
  const limited = await rateLimit(request, "profil-utkast", 60, 3600);
  if (limited) return limited;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Inte inloggad." }, { status: 401 });

  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Ogiltig förfrågan." }, { status: 400 });
  }

  const tolkat = tolkaProfil(body);
  if (tolkat.fel) return NextResponse.json({ error: tolkat.fel }, { status: 400 });

  // Bara en ansökan som väntar har ett utkast. Den som redan är godkänd sparar
  // direkt på bolaget via /api/profil/grunduppgifter.
  const admin = createAdminClient();
  const { data: rad } = await admin
    .from("company_admins")
    .select("id, verified")
    .eq("user_id", user.id)
    .maybeSingle();
  if (!rad || rad.verified) return NextResponse.json({ error: "Inte behörig." }, { status: 403 });

  const utkast = Object.fromEntries(FALT.map((f) => [f, body[f] ?? null]));
  const { error } = await admin.from("company_admins").update({ profil_utkast: utkast }).eq("id", rad.id);

  if (error) {
    console.error("Kunde inte spara profilutkast:", JSON.stringify(error));
    if (error.code === "42703" || error.code === "PGRST204") {
      return NextResponse.json(
        { error: "Databasen saknar fältet för utkast. Kör supabase/migration_profilutkast.sql." },
        { status: 500 }
      );
    }
    return NextResponse.json({ error: "Kunde inte spara. Försök igen." }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
