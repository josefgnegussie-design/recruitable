import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isPlatformAdmin } from "@/lib/platformAdmin";
import { OMRADEN } from "@/lib/yrkesomradesGranskning";
import YrkesomradesKo from "@/components/admin/YrkesomradesKo";

export const dynamic = "force-dynamic";

// Kön över AI-agentens förslag på yrkesområden.
//
// Här hamnar allt agenten inte får skriva själv: avvikelser mot områden som
// bolagen angett, härledda områden som saknar stöd, förslag med medelhög
// säkerhet och bolag som troligen inte är bemanningsbolag.
export default async function YrkesomradenPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/logga-in");
  if (!isPlatformAdmin(user.email)) redirect("/");

  const admin = createAdminClient();

  const [ko, granskade, totalt, tillampade] = await Promise.all([
    admin
      .from("yrkesomrade_forslag")
      .select(
        "id, company_id, nuvarande, forslag, sakerhet, ar_bemanningsbolag, motivering, belagg, skapad_at, " +
          "companies(name, city, slug, claimed, klassificering_harledd, link)"
      )
      .eq("status", "ny")
      .order("ar_bemanningsbolag", { ascending: true })
      .order("skapad_at", { ascending: true })
      .limit(200),
    admin
      .from("companies")
      .select("id", { count: "exact", head: true })
      .not("ai_granskad_at", "is", null)
      .is("retired_at", null)
      .is("dold_at", null),
    admin.from("companies").select("id", { count: "exact", head: true }).is("retired_at", null).is("dold_at", null),
    admin.from("yrkesomrade_forslag").select("id", { count: "exact", head: true }).eq("status", "tillampad"),
  ]);

  if (ko.error) {
    return (
      <div className="admin-sida">
        <h1 className="admin-h1">Yrkesområden</h1>
        <div className="admin-panel">
          <p style={{ margin: 0 }}>
            Kön kunde inte läsas. Är <code>supabase/migration_yrkesomrade_granskning.sql</code> körd?
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="admin-sida">
      <h1 className="admin-h1">Yrkesområden</h1>
      <p style={{ color: "var(--color-muted)", fontSize: 14, maxWidth: 720 }}>
        AI-agenten granskar varje natt bolagens yrkesområden mot bolagsnamn, bolagsordning, beskrivning och
        webbplats. {granskade.count ?? 0} av {totalt.count ?? 0} bolag är granskade.{" "}
        {process.env.YRKESOMRADEN_AUTO === "1"
          ? `Automatiken är påslagen: ${tillampade.count ?? 0} härledda bolag har fått områden skrivna direkt.`
          : "Automatiken är avstängd, så alla förslag väntar här på beslut."}{" "}
        Områden som bolagen själva angett ändras bara när du godkänner det.
      </p>
      <YrkesomradesKo forslag={ko.data ?? []} omraden={OMRADEN} />
    </div>
  );
}
