import MinaSidorTabs from "@/components/admin/MinaSidorTabs";
import MinaSidorStatus from "@/components/admin/MinaSidorStatus";
import ProfilEditor from "@/components/admin/ProfilEditor";
import PremiumManageButton from "@/components/admin/PremiumManageButton";
import Link from "next/link";
import { hamtaBolagskonto, hamtaFlikraknare } from "@/lib/minaSidor";
import { createAdminClient } from "@/lib/supabase/admin";
import { hamtaUtkast, utkastSomFormular } from "@/lib/profilutkast";

const PROFIL_KOLUMNER =
  "id, name, is_premium, vision, description, focus, services, recruiting_roles, link, contact, " +
  "ka, iso_certifications, slideshow, addresses, logo, surveys, company_key_figures, " +
  // Nyckeltalen är bolagets egna sedan migration_nyckeltal.sql.
  "revenue, revenue_year, employees, employees_year, founded";

// "Storgatan 12, 852 30 Sundsvall" ur ansökan, som formulärets adressrad.
function adressUrAnsokan(text) {
  const m = String(text || "").match(/^(.*),\s*(\d{3}\s?\d{2})\s+(.+)$/);
  return m ? [{ street: m[1].trim(), postal_code: m[2], city: m[3].trim() }] : [];
}

// Medan ansökan granskas fylls profilen i som ett utkast. Grunden är bolaget
// om det redan finns i registret, annars det som angavs i ansökan.
async function Utkastsida({ user }) {
  const admin = createAdminClient();
  const { data: rad } = await admin
    .from("company_admins")
    .select("id, claimed_company_id, claimed_company_name, claimed_website, claimed_address, claimed_focus_areas, claimed_services")
    .eq("user_id", user.id)
    .maybeSingle();

  const { data: befintligt } = rad?.claimed_company_id
    ? await admin.from("companies").select(PROFIL_KOLUMNER).eq("id", rad.claimed_company_id).maybeSingle()
    : { data: null };

  const grund = befintligt ?? {
    name: rad?.claimed_company_name,
    focus: rad?.claimed_focus_areas ?? [],
    services: rad?.claimed_services ?? [],
    link: rad?.claimed_website ?? "",
    addresses: adressUrAnsokan(rad?.claimed_address),
  };
  const utkast = rad ? await hamtaUtkast(admin, rad.id) : null;

  return (
    <div style={{ maxWidth: 900, margin: "0 auto", padding: "40px 24px 80px" }}>
      <div className="login-notis" role="status">
        <p style={{ margin: 0 }}>
          Ansökan för {rad?.claimed_company_name || "ert bolag"} granskas. Det ni fyller i här publiceras när den
          är godkänd. <Link href="/mina-sidor">Tillbaka till ansökan</Link>
        </p>
      </div>
      <ProfilEditor company={utkastSomFormular(grund, utkast)} utkastMapp={`utkast/${user.id}`} />
    </div>
  );
}

export default async function ProfilPage({ searchParams }) {
  const params = await searchParams;

  const konto = await hamtaBolagskonto();
  if (konto.tillstand === "granskas") return <Utkastsida user={konto.user} />;
  if (konto.tillstand) return <MinaSidorStatus tillstand={konto.tillstand} adminRow={konto.adminRow} />;

  const { supabase, adminRow } = konto;
  const [raknare, { data: company }] = await Promise.all([
    hamtaFlikraknare(supabase, adminRow.company_id),
    supabase
      .from("companies")
      .select(PROFIL_KOLUMNER)
      .eq("id", adminRow.company_id)
      .single(),
  ]);

  // Hela profilen redigeras av alla verifierade bolag. Fälten är precis det
  // en kund väljer leverantör utifrån, så en betalvägg här gör registret
  // sämre för den sida som flödet börjar hos. Prenumerationen ska i stället
  // knytas till förfrågningarna — knappen nedan finns kvar så länge, så att
  // de som redan betalar kan se och avsluta sin prenumeration.
  return (
    <MinaSidorTabs {...raknare} premiumStatus={params?.premium}>
      <ProfilEditor company={company} />
      {/* Prenumerationen är ägarens ansvar — knappen leder till Stripes
          portal, där den som kommer in kan säga upp abonnemanget. */}
      {company?.is_premium && adminRow.ar_agare && <PremiumManageButton />}
    </MinaSidorTabs>
  );
}
