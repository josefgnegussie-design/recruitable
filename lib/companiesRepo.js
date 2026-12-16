// Registret läses härifrån, inte längre direkt ur lib/companies.js.
//
// Bakgrund: den statiska filen rymmer 59 bolag på 56 kB och skickas i sin helhet
// till varje besökares webbläsare, eftersom sökningen filtrerar listan lokalt.
// Vid ett par tusen bolag blir det närmare två megabyte JavaScript före första
// sökningen, och varje nytt bolag kräver en kodändring och en driftsättning.
// Därför bor registret i companies-tabellen, som redan har alla fälten.
//
// Övergången är gjord så att den inte kan fälla sajten: går databasen inte att
// nå, eller är tabellen ännu inte importerad, faller allt tillbaka på den
// statiska filen och besökaren märker ingen skillnad. Fältet `kalla` i svaret
// talar om vilken väg som användes.

import { createPublicClient } from "@/lib/supabase/public";
import { COMPANIES } from "@/lib/companies";
import { filterCompanies } from "@/lib/helpers";
import { RANGKOLUMNER, rangordna as rangordnaRader } from "@/lib/rangordning";
import { orterIKommun } from "@/lib/kommuner";
import { postorterInom, tolkaRadie } from "@/lib/narOmrade";
import { pgArray, pgVarde } from "@/lib/pgArray";

const GRUNDKOLUMNER =
  "id, name, city, address, office_cities, lat, lng, auktorisation, focus, services, " +
  "surveys, size_band, ka, founded, revenue, revenue_year, employees, employees_year, " +
  "rating, rating_count, vision, description, contact, link, logo, is_premium, claimed, org_number, " +
  "verksamhetsbeskrivning, klassificering_harledd";

// Kolumner som tillkommit efter att registret gått live, och som koden alltså
// kan hinna driftsättas före. Utan skyddet nedan svarar Postgres "column does
// not exist", hela SELECT:en faller, och reservvägen visar den statiska filens
// 59 bolag i stället för registrets tusentals — tyst, för besökaren ser en
// fungerande sökning med fel innehåll.
const SENA_KOLUMNER = [
  { namn: "recruiting_roles", migration: "supabase/migration_yrkesroller.sql" },
  { namn: "slideshow", migration: "supabase/migration_bildspel.sql" },
  { namn: "addresses", migration: "supabase/migration_adresser.sql" },
  { namn: "slug", migration: "supabase/migration_slug.sql" },
  { namn: "merged_into", migration: "supabase/migration_sammanslagning.sql" },
  { namn: "retired_at", migration: "supabase/migration_sammanslagning.sql" },
  { namn: "retired_reason", migration: "supabase/migration_sammanslagning.sql" },
  { namn: "deregistered_at", migration: "supabase/migration_sammanslagning.sql" },
  { namn: "company_key_figures", migration: "supabase/migration_nyckeltal.sql" },
  { namn: "iso_certifications", migration: "supabase/migration_iso.sql" },
];

// Bolag som upphört visas inte i registret — de har gått upp i ett annat bolag
// eller avregistrerats. Filtret hoppas över när kolumnen ännu inte finns: annars
// hade filtret självt fällt frågan och sökningen fallit tillbaka på den statiska
// filens 59 bolag.
//
// Profiluppslagen längre ner filtrerar medvetet INTE. De måste kunna hitta ett
// upphört bolag — det är så besökaren kan skickas vidare till bolaget som lever,
// och så en avregistrering kan visas för den som söker efter bolaget.
function baraSynliga(fraga) {
  return saknade.has("retired_at") ? fraga : fraga.is("retired_at", null);
}

// Fylls i första gången databasen säger att en kolumn saknas, och kostar
// ingenting när migrationerna väl körts.
const saknade = new Set();

function valjKolumner() {
  const extra = SENA_KOLUMNER.filter((k) => !saknade.has(k.namn)).map((k) => k.namn);
  return extra.length ? `${GRUNDKOLUMNER}, ${extra.join(", ")}` : GRUNDKOLUMNER;
}

// Returnerar true om felet gick att lösa genom att sluta be om en kolumn, så
// att anroparen kan göra om frågan. Postgres nämner kolumnen i meddelandet;
// felkoden ensam räcker inte, eftersom 42703 också kan komma av något annat.
function hanteraSaknadKolumn(error) {
  if (!error) return false;
  const text = `${error.message || ""} ${error.details || ""} ${error.hint || ""}`;
  const traff = SENA_KOLUMNER.find((k) => !saknade.has(k.namn) && text.includes(k.namn));
  if (!traff) return false;

  console.warn(
    `companies.${traff.namn} saknas — kör ${traff.migration}. ` +
      "Registret visas utan det fältet tills dess."
  );
  saknade.add(traff.namn);
  return true;
}

export const SIDSTORLEK = 24;

// Om tabellen är tom är registret ännu inte importerat. Svaret cachas kort, så
// att en tom tabell inte ger en extra räkning vid varje sökning.
let tomKontroll = { tom: null, utgar: 0 };
const TOM_CACHE_MS = 60 * 1000;

function fromRow(row) {
  return {
    id: row.id,
    name: row.name,
    city: row.city,
    address: row.address,
    officeCities: row.office_cities ?? [],
    lat: row.lat,
    lng: row.lng,
    auktorisation: row.auktorisation ?? [],
    focus: row.focus ?? [],
    services: row.services ?? [],
    // Yrkesrollerna bolaget självt angett. Saknas kolumnen (reservvägen via den
    // statiska filen, eller en databas där migrationen inte körts) blir den tom
    // och korten visar inga roller i stället för att fela.
    recruitingRoles: row.recruiting_roles ?? [],
    slideshow: row.slideshow ?? [],
    addresses: row.addresses ?? [],
    // Adressvänligt namn. Saknas den — reservvägen via statiska filen, eller
    // en rad som ännu inte backfyllts — används id:t i länkarna i stället.
    slug: row.slug ?? null,
    surveys: row.surveys ?? null,
    sizeBand: row.size_band,
    ka: row.ka,
    // Tom lista när bolaget inte angett någon — och när kolumnen saknas, så att
    // profilen hellre tiger än påstår något.
    iso: row.iso_certifications ?? [],
    founded: row.founded,
    revenue: row.revenue,
    revenueYear: row.revenue_year,
    employees: row.employees,
    employeesYear: row.employees_year,
    // Google-betyget visas inte längre någonstans. Det slogs upp för hand i
    // augusti 2026 för de dryga femtio bolag som gicks igenom då, aldrig för de
    // övriga — 21 av 3 770 hade ett betyg. Korten kunde inte skilja "kollat,
    // inga recensioner" från "aldrig kollat" och visade samma negativa rad för
    // båda, och siffran var odaterad trots att den aldrig uppdaterades. Fältet
    // hämtas ändå: värdena är handresearchade, och en riktig Places-integration
    // skulle bara behöva tända visningen igen.
    rating: row.rating == null ? null : Number(row.rating),
    ratingCount: row.rating_count,
    vision: row.vision,
    // Komponenterna använder `desc`; kolumnen heter description eftersom desc
    // är ett reserverat ord i SQL.
    desc: row.description,
    contact: row.contact,
    link: row.link,
    logo: row.logo,
    isPremium: row.is_premium ?? false,
    // Falskt även för bolagen ur den statiska filen: ingen av dem har tagits
    // över av sitt bolag ännu.
    claimed: row.claimed ?? false,
    // Visas på inbjudningssidan och förifyller registreringen, så att ansökan
    // matchar rätt bolag i granskningskön utan att någon behöver söka fram det.
    orgNumber: row.org_number ?? null,
    // Bolagets egna nyckeltal, vid sidan av registrets kolumner ovan. Profilen
    // visar bolagets tal överst och registrets under som jämförelse; ett fält som
    // saknas här betyder att bolaget inte rört uppgiften.
    companyKeyFigures: row.company_key_figures ?? {},
    // Bolaget visas inte längre i registret. Sökningen filtrerar bort det;
    // profilsidan läser fälten och skickar antingen besökaren vidare till
    // efterträdaren (mergedInto) eller berättar att bolaget avregistrerats.
    retiredAt: row.retired_at ?? null,
    retiredReason: row.retired_reason ?? null,
    mergedInto: row.merged_into ?? null,
    // Avregistreringsdatumet hos Bolagsverket, hämtat av cron-jobbet. Sätts
    // oberoende av retiredAt — det är en uppgift om bolaget, inte ett beslut.
    deregisteredAt: row.deregistered_at ?? null,
    // Bolagets egen formulering ur bolagsordningen, hämtad från Bolagsverket.
    verksamhetsbeskrivning: row.verksamhetsbeskrivning ?? null,
    // Sanna när yrkesområde och tjänst är slutsatser dragna ur den texten och
    // inte uppgifter bolaget självt lämnat.
    klassificeringHarledd: row.klassificering_harledd ?? false,
  };
}

// Ortsfiltret blir en PostgREST-uttryckssträng, där komma och parentes har egen
// betydelse. Allt som inte hör hemma i ett ortsnamn plockas därför bort innan
// värdet stoppas in — annars kan ett filter förvandlas till något annat.
function rensaOrt(ort) {
  return String(ort || "")
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .trim();
}

// Bolag med ett betalt kontor på orten. Ett sådant kontor är en egen enhet i
// offices-tabellen och syns inte i companies — utan det här uppslaget kunde ett
// göteborgsbolag betala för sitt Falkenbergskontor utan att någonsin dyka upp i
// en sökning på Falkenberg, och då fick kontoret aldrig chansen att ta emot en
// förfrågan. Se resolveCompanyContacts i lib/offices.js, som routar mejlet dit.
//
// Egen fråga och inte en join: PostgREST kan bara filtrera på en inbäddad
// tabell med inner join, vilket hade uteslutit alla bolag utan kontorsrader.
// offices har publik läsning (migration_offices.sql), så den anonyma nyckeln
// räcker. rensaOrt har redan tagit bort % och _, så ilike behöver ingen escape.
async function bolagMedKontorI(supabase, ort) {
  const { data, error } = await supabase
    .from("offices")
    .select("company_id")
    .eq("paid", true)
    .ilike("city", ort);

  if (error) {
    // Felet får inte bubbla: det hade kastat hela sökningen till reservvägen,
    // som visar den statiska filens 59 bolag i stället för registrets tusentals.
    // Saknas tabellen är det bara kontorsträffarna som uteblir.
    console.warn("Kunde inte slå upp kontor för ortsfiltret:", error.message);
    return [];
  }

  return [...new Set((data ?? []).map((r) => r.company_id))];
}

async function tabellenArTom(supabase) {
  if (tomKontroll.tom !== null && tomKontroll.utgar > Date.now()) return tomKontroll.tom;

  const { count, error } = await supabase
    .from("companies")
    .select("id", { count: "exact", head: true });

  if (error) throw error;

  tomKontroll = { tom: (count ?? 0) === 0, utgar: Date.now() + TOM_CACHE_MS };
  return tomKontroll.tom;
}

function franStatiskFil({ omrade, omrade2, tjanst, ort, sida, antal, endastKompletta }) {
  let traffar = filterCompanies(COMPANIES, { omrade, omrade2, service: tjanst, ort });
  if (endastKompletta) traffar = traffar.filter((c) => c.desc);
  const fran = (sida - 1) * antal;
  return {
    bolag: traffar.slice(fran, fran + antal),
    totalt: traffar.length,
    kalla: "statisk fil",
  };
}

// Söker i registret. Returnerar en sida i taget — hela listan ska aldrig behöva
// skickas till webbläsaren.
export async function hamtaBolag({
  omrade = "",
  // Ett andra yrkesområde för roller på gränsen mellan två (truckförare: lager
  // och industri). Bolag med något av områdena räknas, och rangordningen sätter
  // dem med huvudområdet först. Gäller bara tillsammans med omrade.
  omrade2 = "",
  tjanst = "",
  ort = "",
  // Kilometer runt orten som också räknas (lib/narOmrade.js). Används av
  // AI-sökfältet när orten ensam har för få bolag. 0 betyder bara orten.
  radie = 0,
  sida = 1,
  antal = SIDSTORLEK,
  // Bara bolag med en skriven beskrivning. Registret rymmer tusentals bolag
  // hämtade ur offentliga källor vars kort skulle bli innehållslösa. Kravet
  // gäller beskrivningen och inte visionen: visionen är bolagets egna ord och
  // fylls i av dem själva, medan beskrivningen finns för alla profiler vi
  // arbetat igenom. Används där bolag ställs ut som exempel — aldrig i
  // sökningen, där alla ska kunna hittas.
  endastKompletta = false,
  // Sortera efter relevans (lib/rangordning.js) i stället för på namn. Används
  // av förfrågningsguiden, som förväljer de översta. Kräver att alla träffar
  // poängsätts innan listan kapas, så det kostar en fråga till.
  rangordna = false,
} = {}) {
  const sidnummer = Math.max(1, Number(sida) || 1);
  const sidstorlek = Math.min(100, Math.max(1, Number(antal) || SIDSTORLEK));
  if (!omrade || omrade2 === omrade) omrade2 = "";
  const reserv = () =>
    franStatiskFil({ omrade, omrade2, tjanst, ort, sida: sidnummer, antal: sidstorlek, endastKompletta });

  try {
    const supabase = createPublicClient();

    if (await tabellenArTom(supabase)) return reserv();

    const fran = (sidnummer - 1) * sidstorlek;
    const rensad = rensaOrt(ort);

    // Ett bolag finns på orten om huvudorten stämmer, om adressen nämner den,
    // om någon av profilens adresser ligger där (office_cities), eller om det
    // har ett betalt kontor där. Tidigare räckte bara de två första, så alla
    // orter utom huvudorten var osynliga i sökningen — trots att profilen
    // skyltade med dem under "Flera orter".
    const kontorsBolag = rensad ? await bolagMedKontorI(supabase, rensad) : [];

    //
    // Är orten en kommun räknas alla dess postorter: bolagen står på sin
    // postort, och utan det missade en sökning på Stockholm de par hundra bolag
    // som står på Bromma, Kista, Hägersten och så vidare (lib/kommuner.js).
    const orter = rensad ? orterIKommun(rensad) : [];
    // Med en radie räknas även närområdets postorter, med sitt avstånd för
    // rangordningen. Utan punkt för orten blir närområdet tomt och sökningen
    // gäller bara orten.
    const km = rensad ? tolkaRadie(radie) : 0;
    const nara = km ? postorterInom(rensad, km) : new Map();
    // Närområdet räknas bara på säte: med adress och kontorsorter för hundratals
    // postorter blev frågan för lång för en adressrad.
    const naraOrter = [...nara.keys()].filter((o) => !orter.includes(o));

    const ortsfilter = () => {
      const delar = [
        `city.in.(${[...orter, ...naraOrter].map(pgVarde).join(",")})`,
        // Adressen räknas bara när orten står som postort efter ett
        // postnummer ("411 35 Göteborg"). Tidigare räckte det att namnet fanns
        // någonstans, så "Göteborgsvägen 219, 445 37 Bohus" blev en träff på
        // Göteborg.
        `address.imatch.${pgVarde(`[0-9] (${orter.join("|")}) *(;|$)`)}`,
        `office_cities.ov.${pgArray(orter)}`,
      ];
      if (kontorsBolag.length) delar.push(`id.in.(${kontorsBolag.join(",")})`);
      return delar.join(",");
    };

    const filtrera = (fraga) => {
      // Värdena citeras: supabase-js skriver arrayen som {a,b} utan
      // citattecken, och då delar Postgres "Lager, logistik och transport" i två
      // element som inget bolag har. Så gav lager, restaurang och el noll träffar.
      if (omrade && omrade2) fraga = fraga.filter("focus", "ov", pgArray([omrade, omrade2]));
      else if (omrade) fraga = fraga.filter("focus", "cs", pgArray([omrade]));
      if (tjanst) fraga = fraga.filter("services", "cs", pgArray([tjanst]));
      if (endastKompletta) fraga = fraga.not("description", "is", null);
      if (rensad) fraga = fraga.or(ortsfilter());
      return baraSynliga(fraga);
    };

    if (rangordna) {
      return await hamtaRangordnade(supabase, filtrera, {
        filter: { omrade, omrade2, tjanst, ort: rensad, orter, nara },
        fran,
        sidstorlek,
      });
    }

    const kor = (kolumner) =>
      filtrera(supabase.from("companies").select(kolumner, { count: "exact" }))
        .order("name")
        .range(fran, fran + sidstorlek - 1);

    let { data, error, count } = await kor(valjKolumner());

    // Ett varv per sen kolumn räcker: varje varv stryker en, och listan är kort.
    for (let i = 0; i < SENA_KOLUMNER.length && error && hanteraSaknadKolumn(error); i++) {
      ({ data, error, count } = await kor(valjKolumner()));
    }

    if (error) throw error;

    return { bolag: (data ?? []).map(fromRow), totalt: count ?? 0, kalla: "databas" };
  } catch (err) {
    console.error("Kunde inte läsa registret ur databasen, använder statiska filen:", err.message);
    return reserv();
  }
}

// Rangordnad sökning i två steg. Först hämtas bara det rangordningen behöver
// för samtliga träffar — en bred sökning kan omfatta hela registret, och
// PostgREST lämnar högst tusen rader per svar, därav skivorna. Sedan hämtas hela
// raden för de bolag som faktiskt visas. Taket på tio skivor finns för att en
// trasig räkning aldrig ska bli en oändlig loop.
async function hamtaRangordnade(supabase, filtrera, { filter, fran, sidstorlek }) {
  const SKIVA = 1000;
  const rader = [];
  for (let i = 0; i < 10; i++) {
    const { data, error } = await filtrera(supabase.from("companies").select(RANGKOLUMNER))
      .order("id")
      .range(i * SKIVA, i * SKIVA + SKIVA - 1);
    if (error) throw error;
    rader.push(...(data ?? []));
    if (!data || data.length < SKIVA) break;
  }

  const ordning = rangordnaRader(rader, filter).slice(fran, fran + sidstorlek);
  if (!ordning.length) return { bolag: [], totalt: rader.length, kalla: "databas" };

  const ids = ordning.map((o) => o.id);
  const kor = (kolumner) => supabase.from("companies").select(kolumner).in("id", ids);

  let { data, error } = await kor(valjKolumner());
  for (let i = 0; i < SENA_KOLUMNER.length && error && hanteraSaknadKolumn(error); i++) {
    ({ data, error } = await kor(valjKolumner()));
  }
  if (error) throw error;

  const perId = new Map((data ?? []).map((r) => [r.id, r]));
  const bolag = ordning
    .filter((o) => perId.has(o.id))
    .map((o) => ({ ...fromRow(perId.get(o.id)), rangordning: o.skal }));

  return { bolag, totalt: rader.length, kalla: "databas" };
}

// Ett enskilt bolag på dess slug. Reservvägen faller tillbaka på den statiska
// filen, som inte har slugar — där matchas namnet i stället, så en profil går
// att nå även när databasen inte svarar.
export async function hamtaBolagMedSlug(slug) {
  const rensad = String(slug || "").toLowerCase();
  if (!/^[a-z0-9-]{1,120}$/.test(rensad)) return null;

  try {
    const supabase = createPublicClient();
    if (await tabellenArTom(supabase)) return null;

    const kor = (kolumner) =>
      supabase.from("companies").select(kolumner).eq("slug", rensad).maybeSingle();

    let { data, error } = await kor(valjKolumner());

    for (let i = 0; i < SENA_KOLUMNER.length && error && hanteraSaknadKolumn(error); i++) {
      ({ data, error } = await kor(valjKolumner()));
    }

    if (error) throw error;
    return data ? fromRow(data) : null;
  } catch (err) {
    console.error(`Kunde inte läsa bolag "${rensad}" ur databasen:`, err.message);
    return null;
  }
}

// Ett enskilt bolag. Samma reservväg som ovan.
export async function hamtaBolagMedId(id) {
  const nummer = Number(id);
  if (!Number.isInteger(nummer)) return null;

  try {
    const supabase = createPublicClient();

    if (await tabellenArTom(supabase)) {
      return COMPANIES.find((c) => c.id === nummer) ?? null;
    }

    const kor = (kolumner) =>
      supabase.from("companies").select(kolumner).eq("id", nummer).maybeSingle();

    let { data, error } = await kor(valjKolumner());

    for (let i = 0; i < SENA_KOLUMNER.length && error && hanteraSaknadKolumn(error); i++) {
      ({ data, error } = await kor(valjKolumner()));
    }

    if (error) throw error;
    return data ? fromRow(data) : null;
  } catch (err) {
    console.error(`Kunde inte läsa bolag ${nummer} ur databasen, använder statiska filen:`, err.message);
    return COMPANIES.find((c) => c.id === nummer) ?? null;
  }
}

// Bolaget som ett sammanslaget bolag leder till. Returnerar null när bolaget
// inte är sammanslaget, så anroparen kan visa profilen som vanligt.
//
// Kedjor hålls platta av utlösarna i migration_sammanslagning.sql — pekar A på B
// och B slås ihop med C, pekas A om till C. Slingan här är ändå kvar: en profil
// som skickar besökaren fram och tillbaka mellan två adresser är värre än en
// profil som visas trots att den slagits ihop.
export async function foljSammanslagning(bolag) {
  let nuvarande = bolag;

  for (let hopp = 0; hopp < 3 && nuvarande?.mergedInto; hopp++) {
    const nasta = await hamtaBolagMedId(nuvarande.mergedInto);
    if (!nasta || nasta.id === bolag.id) return null;
    nuvarande = nasta;
  }

  return nuvarande === bolag ? null : (nuvarande ?? null);
}

// Ett blandat urval till "Urval av bolag" på /rekrytera. Slumpen ligger här och
// inte i sidan, eftersom en komponents rendering ska vara förutsägbar — och för
// att databasen inte kan sortera slumpmässigt via PostgREST.
export async function hamtaUrval(antal = 6, poolStorlek = 24) {
  const { bolag } = await hamtaBolag({ antal: poolStorlek, endastKompletta: true });
  const blandad = [...bolag];
  for (let i = blandad.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [blandad[i], blandad[j]] = [blandad[j], blandad[i]];
  }
  return blandad.slice(0, antal);
}

// Koordinaterna för varje synligt bolag, och inget annat. Används av kartan på
// startsidan, som ritar ut hela registret. Två tal per bolag blir runt 60 kB
// för fyratusen bolag, och det stannar på servern — kartan renderas till SVG
// där och skickas som färdiga prickar.
//
// PostgREST lämnar högst tusen rader per svar, så registret hämtas i skivor.
// Taket på tio skivor finns för att en trasig räkning aldrig ska kunna bli en
// oändlig loop i en sidrendering.
export async function hamtaKoordinater() {
  const franFil = () =>
    COMPANIES.filter((c) => Number.isFinite(c.lat) && Number.isFinite(c.lng)).map((c) => [c.lat, c.lng]);

  try {
    const supabase = createPublicClient();
    const SKIVA = 1000;
    const punkter = [];

    for (let i = 0; i < 10; i++) {
      const kor = () =>
        baraSynliga(
          supabase
            .from("companies")
            .select("lat, lng")
            .not("lat", "is", null)
            .not("lng", "is", null)
            .order("id")
            .range(i * SKIVA, i * SKIVA + SKIVA - 1)
        );

      let { data, error } = await kor();
      if (error && hanteraSaknadKolumn(error)) ({ data, error } = await kor());
      if (error) throw error;

      for (const r of data ?? []) punkter.push([Number(r.lat), Number(r.lng)]);
      if (!data || data.length < SKIVA) break;
    }

    return punkter.length ? punkter : franFil();
  } catch {
    return franFil();
  }
}

// Hur många bolag registret innehåller — används i rubriker ("59 bolag i
// registret") och ska visa den verkliga siffran, inte filens.
export async function raknaBolag() {
  try {
    const supabase = createPublicClient();

    const kor = () =>
      baraSynliga(supabase.from("companies").select("id", { count: "exact", head: true }));

    let { count, error } = await kor();

    // Samma skydd som i sökningen: saknas merged_into ska siffran bli registrets
    // och inte den statiska filens 59.
    if (error && hanteraSaknadKolumn(error)) ({ count, error } = await kor());

    if (error) throw error;
    return count && count > 0 ? count : COMPANIES.length;
  } catch {
    return COMPANIES.length;
  }
}

// Antal bolag per yrkesområde, störst först. Används för etiketterna bredvid
// kartan på startsidan. En fråga per område med samma filter som sökningen, så
// att siffran på etiketten är samma som antalet träffar man landar på.
export async function raknaPerYrkesomrade() {
  const { YRKESOMRADEN } = await import("@/lib/taxonomy");
  const omraden = Object.keys(YRKESOMRADEN);
  const antal = await Promise.all(omraden.map((omrade) => hamtaBolag({ omrade, antal: 1 }).then((r) => r.totalt)));
  return omraden
    .map((omrade, i) => ({ omrade, antal: antal[i] }))
    .filter((r) => r.antal > 0)
    .sort((a, b) => b.antal - a.antal);
}
