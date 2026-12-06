import { NextResponse } from "next/server";
import { rateLimit } from "@/lib/rateLimit";
import { registreraHandelse } from "@/lib/aiSokLogg";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Vad besökaren gjorde efter en AI-sökning: ändrade tolkningen, gav tumme upp
// eller ner, eller skickade en förfrågan. Svarar alltid 204; det finns inget
// för webbläsaren att göra med ett fel.
export async function POST(request) {
  const limited = await rateLimit(request, "ai-sok-handelse", 60, 3600);
  if (limited) return limited;

  try {
    const { sokId, typ, varde } = await request.json();
    await registreraHandelse(sokId, typ, varde);
  } catch {
    // Trasig kropp: inget att spara.
  }
  return new NextResponse(null, { status: 204 });
}
