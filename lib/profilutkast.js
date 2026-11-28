import { profilKolumner, tolkaProfil } from "@/lib/profilUppgifter";

// Utkastet till profilen som den sökande fyllt i under granskningen.
// Se supabase/migration_profilutkast.sql.

// Läser utkastet. Saknas kolumnen (migrationen inte körd) blir det inget
// utkast, i stället för ett fel som stoppar sidan eller godkännandet.
export async function hamtaUtkast(admin, ansokanId) {
  const { data, error } = await admin
    .from("company_admins")
    .select("profil_utkast")
    .eq("id", ansokanId)
    .maybeSingle();
  if (error) return null;
  return data?.profil_utkast ?? null;
}

// Skriver utkastet till bolaget och tömmer det. Anropas när ansökan godkänts,
// för hand eller automatiskt. Ett utkast som inte går igenom kontrollerna
// (reglerna kan ha skärpts sedan det sparades) hoppas över hellre än att
// stoppa godkännandet: personen kan fylla i profilen igen på Mina sidor.
export async function publiceraUtkast(admin, ansokanId, bolagId) {
  const utkast = await hamtaUtkast(admin, ansokanId);
  if (!utkast) return false;

  const tolkat = tolkaProfil(utkast);
  if (tolkat.fel) {
    console.error(`Profilutkastet för ansökan ${ansokanId} gick inte igenom kontrollen: ${tolkat.fel}`);
    return false;
  }

  const { data: fore } = await admin
    .from("companies")
    .select("company_key_figures")
    .eq("id", bolagId)
    .maybeSingle();

  const { error } = await admin
    .from("companies")
    .update(profilKolumner(tolkat.uppgifter, fore?.company_key_figures))
    .eq("id", bolagId);
  if (error) {
    console.error("Kunde inte publicera profilutkast:", JSON.stringify(error));
    return false;
  }

  await admin.from("company_admins").update({ profil_utkast: null }).eq("id", ansokanId);
  return true;
}

// Bolagets rad som profilformuläret förväntar sig, byggd ur utkastet. Det som
// utkastet inte rört tas från grunden: det befintliga bolaget, eller för ett
// nytt bolag uppgifterna i ansökan.
export function utkastSomFormular(grund, utkast) {
  if (!utkast) return grund;
  return {
    ...grund,
    vision: utkast.vision ?? grund.vision,
    description: utkast.description ?? grund.description,
    focus: utkast.focus ?? grund.focus,
    services: utkast.services ?? grund.services,
    recruiting_roles: utkast.recruitingRoles ?? grund.recruiting_roles,
    link: utkast.link ?? grund.link,
    contact: utkast.contact ?? grund.contact,
    ka: utkast.ka ?? grund.ka,
    iso_certifications: utkast.iso ?? grund.iso_certifications,
    logo: utkast.logo ?? grund.logo,
    slideshow: utkast.slideshow ?? grund.slideshow,
    addresses: utkast.addresses ?? grund.addresses,
    surveys: utkast.surveys ?? grund.surveys,
    company_key_figures: {
      ...(grund.company_key_figures || {}),
      revenue: utkast.revenue ?? grund.company_key_figures?.revenue ?? null,
      revenue_year: utkast.revenueYear ?? grund.company_key_figures?.revenue_year ?? null,
      employees: utkast.employees ?? grund.company_key_figures?.employees ?? null,
      employees_year: utkast.employeesYear ?? grund.company_key_figures?.employees_year ?? null,
    },
  };
}
