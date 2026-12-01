import { NextResponse } from "next/server";
import { kravBolagsadmin } from "@/lib/bolagsadmin";
import { getStripe } from "@/lib/stripe";
import { rateLimit } from "@/lib/rateLimit";
import { hittaPaket, krediterText } from "@/lib/krediter";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Skapar en Stripe Checkout-session för ett kreditpaket. Krediterna läggs till
// först när Stripe bekräftat betalningen, i /api/stripe/webhook — aldrig här.
//
// Bara huvudadministratören (ar_agare, den som tog över profilen) får köpa, så
// att ingen inbjuden kollega handlar på bolagets kort utan lov. Bolaget avgörs
// av den inloggades egen koppling, aldrig av klienten, och priset av paketets
// id i lib/krediter.js — klienten skickar bara vilket paket.
export async function POST(request) {
  const limited = await rateLimit(request, "stripe-kop-krediter", 20, 3600);
  if (limited) return limited;

  const { fel, admin, rad, user } = await kravBolagsadmin({ kravAgare: true });
  if (fel) return fel;

  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Ogiltig förfrågan." }, { status: 400 });
  }

  const paket = hittaPaket(body?.paket);
  if (!paket) {
    return NextResponse.json({ error: "Välj ett av paketen." }, { status: 400 });
  }

  // Förfrågan som köpet gjordes från, om något. Används bara för att komma
  // tillbaka till rätt kort efter betalningen.
  const tillbakaTill = typeof body?.recipientId === "string" && UUID_RE.test(body.recipientId)
    ? body.recipientId
    : null;

  // Momsen läggs på med en skattesats skapad i Stripe (25 %, exklusive). Utan
  // den hade bolagen debiterats priset utan moms.
  const skattesats = process.env.STRIPE_MOMS_SKATTESATS_ID;
  if (!skattesats) {
    console.error("STRIPE_MOMS_SKATTESATS_ID saknas.");
    return NextResponse.json({ error: "Betalning är inte konfigurerad än." }, { status: 500 });
  }

  const { data: company } = await admin
    .from("companies")
    .select("id, name, stripe_customer_id")
    .eq("id", rad.company_id)
    .maybeSingle();

  if (!company) {
    return NextResponse.json({ error: "Hittades inte." }, { status: 404 });
  }

  const stripe = getStripe();
  const origin = request.headers.get("origin") || new URL(request.url).origin;
  const metadata = {
    typ: "krediter",
    companyId: String(company.id),
    paket: paket.id,
    userId: user.id,
  };
  const retur = (utfall) =>
    tillbakaTill
      ? `${origin}/mina-sidor/forfragningar/${tillbakaTill}?kop=${utfall}`
      : `${origin}/mina-sidor/krediter?kop=${utfall}`;

  try {
    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      line_items: [
        {
          price_data: {
            currency: "sek",
            unit_amount: paket.prisOre,
            tax_behavior: "exclusive",
            product_data: {
              name: `${krediterText(paket.antal)} på Recruitable`,
              description: "Varje kredit låser upp en förfrågan. Gäller i 12 månader från köpet.",
            },
          },
          quantity: 1,
          tax_rates: [skattesats],
        },
      ],
      // Samma Stripe-kund för alla bolagets köp. Finns ingen skapas en, och
      // webhooken sparar den på bolaget.
      ...(company.stripe_customer_id
        ? { customer: company.stripe_customer_id, customer_update: { name: "auto", address: "auto" } }
        : { customer_creation: "always", customer_email: user.email }),
      // Bolagen behöver en faktura med vårt och deras momsnummer som underlag i
      // sin bokföring. Fakturan blir också kvittot i historiken.
      billing_address_collection: "required",
      tax_id_collection: { enabled: true },
      invoice_creation: {
        enabled: true,
        invoice_data: {
          description: `${krediterText(paket.antal)} för ${company.name}`,
          metadata,
        },
      },
      client_reference_id: String(company.id),
      metadata,
      payment_intent_data: { metadata },
      locale: "sv",
      success_url: retur("klart"),
      cancel_url: retur("avbrutet"),
    });

    return NextResponse.json({ url: session.url });
  } catch (err) {
    console.error("Kunde inte skapa kassan för krediter:", err.message);
    return NextResponse.json({ error: "Kunde inte öppna betalningen. Försök igen." }, { status: 502 });
  }
}
