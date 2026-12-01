import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getStripe } from "@/lib/stripe";
import { GILTIGHET_KOP_DAGAR, hittaPaket } from "@/lib/krediter";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Stripe anropar den här routen direkt (inte via klienten), och verifierar
// sig med en signatur i headern — därför läses kroppen som rå text istället
// för JSON, annars går signaturkontrollen inte att göra.
export async function POST(request) {
  const signature = request.headers.get("stripe-signature");
  const body = await request.text();

  if (!signature || !process.env.STRIPE_WEBHOOK_SECRET) {
    return NextResponse.json({ error: "Saknar signatur eller konfiguration." }, { status: 400 });
  }

  const stripe = getStripe();
  let event;
  try {
    event = stripe.webhooks.constructEvent(body, signature, process.env.STRIPE_WEBHOOK_SECRET);
  } catch (err) {
    console.error("Ogiltig Stripe-webhooksignatur:", err.message);
    return NextResponse.json({ error: "Ogiltig signatur." }, { status: 400 });
  }

  const admin = createAdminClient();

  // Lägger till ett betalt kreditköp. Antalet tas ur paketet på servern och
  // beloppet ur sessionen (exkl. moms) — aldrig ur något klienten kunnat
  // påverka. Databasen registrerar varje session högst en gång, så en
  // omleverans från Stripe ger inte dubbla krediter.
  async function laggTillKrediter(session) {
    const companyId = Number(session.metadata?.companyId);
    const paket = hittaPaket(session.metadata?.paket);
    if (!companyId || !paket) {
      // Kan inte bli rätt av att Stripe försöker igen — loggas och kvitteras.
      console.error(`Kreditköp ${session.id} saknar bolag eller giltigt paket i metadata.`);
      return;
    }

    // Fakturan är kvittot i bolagets historik. Saknas den går köpet ändå igenom.
    let kvittoUrl = null;
    const fakturaId = typeof session.invoice === "string" ? session.invoice : session.invoice?.id;
    if (fakturaId) {
      try {
        const faktura = await stripe.invoices.retrieve(fakturaId);
        kvittoUrl = faktura.hosted_invoice_url || faktura.invoice_pdf || null;
      } catch (err) {
        console.error(`Kunde inte hämta faktura ${fakturaId}:`, err.message);
      }
    }

    const { data: ny, error } = await admin.rpc("kredit_lagg_till_kop", {
      p_company: companyId,
      p_session: session.id,
      p_antal: paket.antal,
      p_belopp_ore: session.amount_subtotal ?? paket.prisOre,
      p_dagar: GILTIGHET_KOP_DAGAR,
      p_kvitto_url: kvittoUrl,
    });
    if (error) throw new Error(`Kunde inte lägga till krediter för bolag ${companyId}: ${JSON.stringify(error)}`);

    // Stripe-kunden sparas på bolaget vid första köpet, så att nästa köp och
    // fakturorna hamnar på samma kund.
    if (ny && session.customer) {
      const kundId = typeof session.customer === "string" ? session.customer : session.customer.id;
      const { error: kundFel } = await admin
        .from("companies")
        .update({ stripe_customer_id: kundId })
        .eq("id", companyId)
        .is("stripe_customer_id", null);
      if (kundFel) console.error(`Kunde inte spara Stripe-kund för bolag ${companyId}:`, JSON.stringify(kundFel));
    }
  }

  // Ett betalt kontor (se /api/stripe/skapa-kontor-checkout). Kontoren är en
  // egen prenumeration och berörs inte av krediterna.
  async function setOfficePaid(officeId, { paid, subscriptionId, checkoutSessionId }) {
    if (!officeId) return;
    const update = { paid };
    if (subscriptionId) update.stripe_subscription_id = subscriptionId;
    if (checkoutSessionId) update.stripe_checkout_session_id = checkoutSessionId;

    const { error } = await admin.from("offices").update(update).eq("id", officeId);
    if (error) throw new Error(`Kunde inte uppdatera betalstatus för kontor ${officeId}: ${JSON.stringify(error)}`);
  }

  // Allt som rör statusskrivning ligger i try/catch: misslyckas skrivningen
  // ska routen svara med fel, så att Stripe levererar om eventet (upp till
  // tre dygn). Ett 200-svar på en misslyckad skrivning gör felet permanent.
  try {
    switch (event.type) {
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded": {
        const session = event.data.object;

        if (session.metadata?.typ === "krediter") {
          // Kort är betalda när sessionen slutförs. Betalsätt som dras senare
          // kommer som async_payment_succeeded, och krediterna väntar på det.
          if (session.payment_status === "paid") await laggTillKrediter(session);
          break;
        }

        const officeId = session.metadata?.officeId;
        if (officeId && event.type === "checkout.session.completed") {
          await setOfficePaid(officeId, {
            paid: true,
            subscriptionId: session.subscription,
            checkoutSessionId: session.id,
          });
        }
        // Premium-prenumerationen är ersatt av krediterna och säljs inte längre.
        break;
      }

      case "customer.subscription.updated": {
        const subscription = event.data.object;
        const status = subscription.status;
        const paying = status === "active" || status === "trialing";
        // Betalningen har fallerat men prenumerationen lever — Stripe gör fler
        // försök. Rör inte statusen, annars släcks profilen för en kund som
        // med all sannolikhet betalar inom något dygn.
        const inDunning = status === "past_due" || status === "unpaid";

        // Bara kontoren har prenumerationer kvar; Premium är ersatt av krediterna.
        const officeId = subscription.metadata?.officeId;
        if (officeId && !inDunning) {
          await setOfficePaid(officeId, { paid: paying, subscriptionId: subscription.id });
        }
        break;
      }

      case "customer.subscription.deleted": {
        const subscription = event.data.object;
        const officeId = subscription.metadata?.officeId;
        if (officeId) await setOfficePaid(officeId, { paid: false });
        break;
      }

      default:
        break;
    }
  } catch (err) {
    console.error(`Webhook ${event.type} kunde inte behandlas:`, err.message);
    return NextResponse.json({ error: "Kunde inte behandla eventet." }, { status: 500 });
  }

  return NextResponse.json({ received: true });
}
