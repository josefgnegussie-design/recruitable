import MinaSidorTabs from "@/components/admin/MinaSidorTabs";
import MinaSidorStatus from "@/components/admin/MinaSidorStatus";
import KreditPanel from "@/components/admin/KreditPanel";
import { createAdminClient } from "@/lib/supabase/admin";
import { hamtaBolagskonto, hamtaFlikraknare } from "@/lib/minaSidor";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Vad varje händelse heter i historiken.
function beskrivning(h) {
  if (h.typ === "kop") return `Köpte ${h.antal} krediter`;
  if (h.typ === "start") return "Startkrediter";
  if (h.typ === "manuell") return "Krediter från Recruitable";
  if (h.typ === "utgang") return "Krediter gick ut";
  if (h.typ === "upplasning") {
    const inq = h.inquiry_recipients?.inquiries;
    const vad = [inq?.search_role || inq?.focus_area, inq?.city].filter(Boolean).join(", ");
    return vad ? `Låste upp: ${vad}` : "Låste upp en förfrågan";
  }
  return h.typ;
}

// Historiken som den visas: saldot efter varje händelse, räknat från början,
// och nyast först.
function byggHistorik(handelser) {
  let lopande = 0;
  const rader = [];
  for (const h of handelser) {
    lopande += h.antal;
    rader.push({
      id: h.id,
      datum: h.created_at,
      beskrivning: beskrivning(h),
      antal: h.antal,
      saldoEfter: lopande,
      kvittoUrl: h.typ === "kop" ? h.kreditposter?.kvitto_url ?? null : null,
      giltigTill: h.typ === "start" || h.typ === "kop" ? h.kreditposter?.giltig_till ?? null : null,
    });
  }
  return rader.reverse();
}

// Fliken Krediter: saldot, köp av fler och historiken med kvitton.
//
// Läses med service role. Tabellerna har inga RLS-policyer — bolagen ska inte
// kunna läsa eller ändra dem direkt — och behörigheten är redan avgjord av
// hamtaBolagskonto: verifierad admin, och company_id styr vilka rader som hämtas.
export default async function KrediterPage({ searchParams }) {
  const params = (await searchParams) ?? {};

  const konto = await hamtaBolagskonto();
  if (konto.tillstand) return <MinaSidorStatus tillstand={konto.tillstand} adminRow={konto.adminRow} />;

  const { supabase, adminRow } = konto;
  const companyId = adminRow.company_id;
  const admin = createAdminClient();

  // Räknarna först: de delar ut startkrediterna, som ska synas i historiken nedan.
  const raknare = await hamtaFlikraknare(supabase, companyId);
  const [{ data: nastaUtgang }, { data: handelser, error }] = await Promise.all([
    admin
      .from("kreditposter")
      .select("kvar, giltig_till")
      .eq("company_id", companyId)
      .gt("kvar", 0)
      .gt("giltig_till", new Date().toISOString())
      .order("giltig_till", { ascending: true })
      .limit(1)
      .maybeSingle(),
    admin
      .from("kredithandelser")
      .select("id, typ, antal, created_at, kreditposter(kvitto_url, giltig_till), inquiry_recipients(inquiries(search_role, focus_area, city))")
      .eq("company_id", companyId)
      .order("id", { ascending: true }),
  ]);

  if (error) console.error("Kunde inte läsa kredithistoriken:", JSON.stringify(error));

  const historik = byggHistorik(handelser ?? []);

  const forfragan = typeof params.forfragan === "string" && UUID_RE.test(params.forfragan) ? params.forfragan : null;

  return (
    <MinaSidorTabs {...raknare} kopStatus={params.kop}>
      <KreditPanel
        nastaUtgang={nastaUtgang ?? null}
        historik={historik}
        historikSaknas={Boolean(error)}
        kanKopa={Boolean(adminRow.ar_agare)}
        forfragan={forfragan}
      />
    </MinaSidorTabs>
  );
}
