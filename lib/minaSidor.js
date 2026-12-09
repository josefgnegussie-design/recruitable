import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isPlatformAdmin } from "@/lib/platformAdmin";
import { efterBekraftelse } from "@/lib/overtagandeServer";
import { INQUIRIES_PAGE_SIZE, mapInquiryRow } from "@/lib/inquiries";
import { PROFILFALT_KOLUMNER, profilFullstandighet } from "@/lib/profilFullstandighet";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Vem som tittar på Mina sidor och om kontot får se något där. Delad av alla
// flikar, som numera är egna sidor med egna adresser.
//
// Kontrollen görs i varje sida och inte i en gemensam layout: en layout
// renderas inte om vid navigering mellan flikarna, så en behörighet som bara
// avgjorts där gäller inte för nästa sida. cache() gör att samma begäran ändå
// bara frågar Supabase en gång, hur många komponenter som än anropar.
//
// Returnerar { tillstand } när kontot inte är redo (väntar på granskning,
// saknar bolag), annars { supabase, user, adminRow }.
export const hamtaBolagskonto = cache(async () => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // Middlewaren skickar redan den utloggade till inloggningen med ?next=, men
  // sidan får inte lita på att den kört.
  if (!user) redirect("/logga-in");

  // Recruitables egna konton har inget bolag att administrera och landade
  // förut på "Vi hittar ingen bolagskoppling för det här kontot". Inloggningen
  // skickar alla hit, så omdirigeringen hör hemma här och inte i formuläret —
  // då gäller den oavsett vilken väg man kom in.
  if (isPlatformAdmin(user.email)) redirect("/admin");

  const { data: adminRow, error } = await supabase
    .from("company_admins")
    .select("id, company_id, verified, ar_agare, auto_godkann, claimed_company_id, claimed_company_name, claimed_org_number, created_at")
    .eq("user_id", user.id)
    .maybeSingle();

  // Ett fel i frågan är inte samma sak som att kopplingen saknas. Förut visades
  // "inte kopplat till något bolag" även när frågan föll, till exempel för att
  // en kolumn saknades (migrationen inte körd) eller för att kontot hade två
  // rader. Då såg ett fungerande bolagskonto ut att ha tappat sitt bolag, och
  // felet syntes ingenstans. Nu loggas det och sidan visar ett fel i stället.
  if (error) {
    console.error(`Kunde inte läsa bolagskopplingen för ${user.id}:`, JSON.stringify(error));
    throw new Error("Kunde inte läsa bolagskopplingen.");
  }

  if (!adminRow) return { tillstand: "saknas", user };

  // Reserv för /auth/confirm. Bekräftades adressen utan att aktiveringen gick
  // igenom görs den här, annars står kontot kvar i ett läge ingen granskar.
  if (!adminRow.verified && adminRow.auto_godkann) {
    const utfall = await efterBekraftelse(createAdminClient(), user);
    if (utfall === "aktiverad") redirect("/mina-sidor?valkommen=1");
  }

  if (!adminRow.verified) return { tillstand: "granskas", user, adminRow };
  if (!adminRow.company_id) return { tillstand: "okopplad", user, adminRow };

  return { supabase, user, adminRow };
});

// Det flikraden behöver oavsett vilken flik som visas: hur många förfrågningar
// som väntar på svar och hur många kontor bolaget har. Bägge är räkningar
// (head: true) och hämtar inga rader.
//
// Obesvarade räknas i databasen och inte ur den inlästa listan. Listan är bara
// första sidan, och på profil- och kontorsfliken läses den inte alls.
export async function hamtaFlikraknare(supabase, companyId) {
  const [{ count: obesvarade }, { count: antalKontor }] = await Promise.all([
    // Service role av samma skäl som listan nedan, och med samma modereringsgrind.
    createAdminClient()
      .from("inquiry_recipients")
      .select("id, inquiries!inner(moderation_status)", { count: "exact", head: true })
      .eq("company_id", companyId)
      .eq("status", "pending")
      .eq("inquiries.moderation_status", "approved"),
    supabase.from("offices").select("id", { count: "exact", head: true }).eq("company_id", companyId),
  ]);

  return { obesvarade: obesvarade ?? 0, antalKontor: antalKontor ?? 0 };
}

// Översikten överst på förfrågningsfliken: hur komplett profilen är och hur
// många som tittat på den. Två frågor, oavsett hur många förfrågningar bolaget
// har; antalet obesvarade kommer redan från hamtaFlikraknare.
//
// Profilvisningarna räknas ur site_events, som vår egen sidvisningsmätning
// redan fyller. Profilen nås både på slug och på id, så båda adresserna
// räknas. Saknas tabellen (migration_statistik.sql inte körd) eller går
// frågan fel blir siffran null, och översikten visar den inte.
const DAGAR_VISNINGAR = 30;

export async function hamtaOversikt(companyId) {
  const admin = createAdminClient();
  const { data: company } = await admin
    .from("companies")
    .select(`id, slug, ${PROFILFALT_KOLUMNER}`)
    .eq("id", companyId)
    .maybeSingle();

  if (!company) return { profil: null, profilvisningar: null, profiladress: null };

  const adresser = [`/bolag/${company.id}`, company.slug && `/bolag/${company.slug}`].filter(Boolean);
  const fran = new Date(Date.now() - DAGAR_VISNINGAR * 24 * 60 * 60 * 1000).toISOString();
  const { count, error } = await admin
    .from("site_events")
    .select("id", { count: "exact", head: true })
    .eq("event_type", "sidvisning")
    .in("path", adresser)
    .gte("occurred_at", fran);

  return {
    profil: profilFullstandighet(company),
    profilvisningar: error ? null : count ?? 0,
    profiladress: adresser[adresser.length - 1],
  };
}

// Första sidan av bolagets förfrågningar.
//
// Hämtar bara de senaste INQUIRIES_PAGE_SIZE — fler sidor laddas vid behov via
// /api/mina-sidor/forfragan-lista. Annars skulle ett bolag med många
// förfrågningar över tid göra sidan tyngre och tyngre.
//
// Läses med service role och inte med besökarens session: bolagen har inte
// längre select på inquiries (migration_forfragan_sekretess.sql), eftersom den
// policyn gav dem hela raden — inklusive kundens namn och mejl — innan de
// accepterat och betalat för leaden. Behörigheten är redan avgjord av
// hamtaBolagskonto: adminRow är verifierad och company_id styr vilka rader som
// hämtas.
export async function hamtaForfragningar(companyId) {
  const { data: inquiryRows } = await createAdminClient()
    .from("inquiry_recipients")
    .select("id, company_id, created_at, status, inquiries!inner(*)")
    .eq("company_id", companyId)
    // Modereringsgrinden. Den satt i RLS-policyn på inquiry_recipients, som slog
    // upp inquiries.moderation_status — men servicerollen går förbi RLS, och
    // mottagarraderna skapas redan när förfrågan skickas in. Utan filtret här
    // skulle bolagen se förfrågningar du ännu inte granskat.
    .eq("inquiries.moderation_status", "approved")
    .order("created_at", { ascending: false })
    .limit(INQUIRIES_PAGE_SIZE + 1);

  const rows = inquiryRows || [];
  return {
    hasMore: rows.length > INQUIRIES_PAGE_SIZE,
    inquiries: rows
      .slice(0, INQUIRIES_PAGE_SIZE)
      .filter((row) => row.inquiries)
      .map(mapInquiryRow),
  };
}

// En enskild förfrågan, för länkarna i mejlen. Null om den inte finns, inte är
// granskad eller hör till ett annat bolag — sidan svarar då 404 i alla tre
// fallen, så att adressen inte avslöjar att ett id finns hos någon annan.
export async function hamtaForfragan(companyId, recipientId) {
  if (typeof recipientId !== "string" || !UUID_RE.test(recipientId)) return null;

  const { data: row } = await createAdminClient()
    .from("inquiry_recipients")
    .select("id, company_id, created_at, status, inquiries!inner(*)")
    .eq("id", recipientId)
    .eq("company_id", companyId)
    .eq("inquiries.moderation_status", "approved")
    .maybeSingle();

  return row?.inquiries ? mapInquiryRow(row) : null;
}
