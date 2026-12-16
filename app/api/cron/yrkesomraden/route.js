import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { korOmgang } from "@/lib/yrkesomradesGranskning";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Nattlig AI-granskning av yrkesområden.
//
// Varje natt granskas de bolag som aldrig granskats, nya bolag först i kön
// eftersom de saknar ai_granskad_at. Finns inga ogranskade tar körningen de som
// granskades längst bort i tiden, så att hela registret gås igenom på nytt med
// jämna mellanrum. Förslag som behöver beslut hamnar i /admin/yrkesomraden.
export async function GET(request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    console.error("CRON_SECRET saknas — granskningen av yrkesområden vägrar köra oskyddad.");
    return NextResponse.json({ error: "Saknar konfiguration." }, { status: 500 });
  }
  if (request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Obehörig." }, { status: 401 });
  }

  try {
    const summa = await korOmgang(createAdminClient());
    return NextResponse.json(summa);
  } catch (e) {
    console.error("Granskningen av yrkesområden misslyckades:", e?.message);
    return NextResponse.json(
      { error: "Granskningen misslyckades. Är supabase/migration_yrkesomrade_granskning.sql körd?" },
      { status: 500 }
    );
  }
}
