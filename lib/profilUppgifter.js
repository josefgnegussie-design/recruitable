import { YRKESOMRADEN, GILTIGA_TJANSTER } from "@/lib/taxonomy";
import { giltigaAdresser, normaliseraAdress, orterUrAdresser } from "@/lib/adresser";
import { GILTIGA_ISO } from "@/lib/iso";
import { byggEgnaNyckeltal, giltigOmsattning, giltigtArtal } from "@/lib/nyckeltal";

// Tolkning och kontroll av profilformuläret, delad av två vägar in: bolagets
// egen profil (/api/profil/grunduppgifter) och utkastet som den som väntar på
// granskning fyller i (/api/profil/utkast). Samma regler för båda, så att ett
// utkast som godkänns aldrig kan innehålla något profilen själv skulle avvisa.

const VALID_AREAS = new Set(Object.keys(YRKESOMRADEN));
const VALID_ROLES = new Set(Object.values(YRKESOMRADEN).flat());

const MAX_BILDSPEL = 5;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Årtalet är obligatoriskt: ett betyg utan år går inte att värdera, och en
// mätning från 2019 ska inte kunna läsas som färsk. Inga mätningar i framtiden.
function giltigUndersokning(v) {
  if (v === null || v === undefined) return true;
  if (typeof v !== "object") return false;
  const { score, source, year } = v;
  return (
    typeof score === "number" &&
    Number.isFinite(score) &&
    score >= 1 &&
    score <= 5 &&
    Number.isInteger(year) &&
    year >= 2000 &&
    year <= new Date().getFullYear() &&
    typeof source === "string" &&
    source.length <= 200
  );
}

// Uppgifter bolaget själv svarar för. De objektiva fälten — namn, org.nummer,
// adress, omsättning, antal anställda, grundat år — går medvetet inte att ändra
// här. De kommer från Bolagsverket och årsredovisningar, och är hela skälet att

// Returnerar { fel } med ett besked att visa, eller { uppgifter } i den form
// profilKolumner tar emot.
export function tolkaProfil(body) {
  const { vision, description, focus, services, recruitingRoles, link, contact, ka, iso, logo, slideshow, addresses, surveys } =
    body || {};

  // Bolagets egna nyckeltal. De sparas VID SIDAN av registrets kolumner, som
  // aldrig rörs härifrån — se lib/nyckeltal.js för varför båda behövs.
  const egnaIn = {
    revenue: body?.revenue ?? null,
    revenue_year: body?.revenueYear ?? null,
    employees: body?.employees ?? null,
    employees_year: body?.employeesYear ?? null,
    // Grundat tas inte emot: det är en registreringsuppgift, inte ett tal som
    // åldras mellan boksluten. Skickar en klient ändå med det ignoreras det här.
  };

  const text = (v, max) => typeof v === "string" && v.length <= max;
  const lista = (v, giltiga, max) => Array.isArray(v) && v.length <= max && v.every((x) => giltiga.has(x));

  const webbplatsOk =
    !link || (typeof link === "string" && link.length <= 200 && /^https?:\/\/|^www\./i.test(link));

  const bildOk = (v) =>
    typeof v === "string" && v.length <= 2000 && (v.startsWith("/") || v.startsWith("https://"));

  const loggaOk = !logo || bildOk(logo);

  // Taket sätts även här och inte bara i formuläret — gränsen finns för att
  // profilen ska gå att överblicka, och den som postar direkt mot routen ska
  // inte kunna kringgå den.
  const bildspelOk = Array.isArray(slideshow) && slideshow.length <= MAX_BILDSPEL && slideshow.every(bildOk);

  const adresserOk = giltigaAdresser(addresses);

  if (
    !text(vision, 500) ||
    !text(description, 2000) ||
    !lista(focus, VALID_AREAS, 21) ||
    !lista(services, GILTIGA_TJANSTER, 4) ||
    // Taket är hela taxonomin: ett bolag som rekryterar brett ska kunna säga det.
    !lista(recruitingRoles, VALID_ROLES, VALID_ROLES.size) ||
    !webbplatsOk ||
    !loggaOk ||
    !bildspelOk ||
    !adresserOk ||
    typeof ka !== "boolean" ||
    !lista(iso, GILTIGA_ISO, GILTIGA_ISO.size) ||
    (contact && (typeof contact !== "string" || contact.length > 254 || !EMAIL_RE.test(contact))) ||
    typeof surveys !== "object" ||
    surveys === null ||
    !giltigUndersokning(surveys.customer_satisfaction) ||
    !giltigUndersokning(surveys.employee_satisfaction) ||
    !giltigtArtal(egnaIn.revenue_year) ||
    !giltigtArtal(egnaIn.employees_year)
  ) {
    return { fel: "Ofullständig eller ogiltig förfrågan." };
  }

  // Omsättningen får ett eget besked. Den är tvingande i Mkr, och ett bolag som
  // skrivit "18,4 miljoner" ska få veta vad som är fel i stället för att gissa
  // vilket av tjugo fält som stoppade sparningen.
  if (!giltigOmsattning(egnaIn.revenue)) {
    return { fel: "Omsättningen anges i miljoner kronor, som ett tal: 18,4 för 18,4 Mkr och 0,3 för 300 tkr." };
  }

  return {
    uppgifter: {
      vision,
      description,
      focus,
      services,
      recruitingRoles,
      link,
      contact,
      ka,
      iso,
      logo,
      slideshow,
      addresses: addresses.map(normaliseraAdress),
      surveys,
      egnaNyckeltal: egnaIn,
    },
  };
}

// Kolumnerna i companies som uppgifterna skrivs till. foreNyckeltal är bolagets
// tidigare company_key_figures, så att ett datum bara sätts om när uppgiften
// faktiskt ändrats.
export function profilKolumner(u, foreNyckeltal) {
  return {
    // Registrets kolumner — revenue, employees, founded — rörs INTE här. De
    // kommer ur Bolagsverket och årsredovisningar och är jämförelsetalet som
    // står kvar under bolagets egen siffra på profilen.
    company_key_figures: byggEgnaNyckeltal(foreNyckeltal, u.egnaNyckeltal),
    vision: u.vision.trim() || null,
    description: u.description.trim() || null,
    focus: u.focus,
    services: u.services,
    recruiting_roles: u.recruitingRoles,
    link: u.link?.trim() || null,
    contact: u.contact?.trim() || null,
    ka: u.ka,
    // Dubbletter bort, så att samma certifiering inte kan stå två gånger.
    iso_certifications: [...new Set(u.iso)],
    logo: u.logo?.trim() || null,
    slideshow: u.slideshow,
    addresses: u.addresses,
    // Härleds ur adresserna i stället för att fyllas i separat. office_cities
    // är det sökkorten och profilens Snabbfakta läser, och två fält för samma
    // uppgift skulle förr eller senare säga emot varandra. Dubbletter faller
    // bort och ordningen behålls — bolaget har lagt adresserna i den ordning
    // de vill bli lästa.
    office_cities: orterUrAdresser(u.addresses),
    surveys: u.surveys,
    // Uppgifterna kommer nu från bolaget självt. Profilen är därmed varken
    // oövertagen eller härledd ur bolagsnamn och bolagsordning, och besökaren ska inte
    // längre se vare sig inbjudan att ta över den eller förbehållet om att
    // inriktningen är en gissning.
    claimed: true,
    klassificering_harledd: false,
    updated_at: new Date().toISOString(),
  };
}

// Utkastet sparas i samma form som formuläret skickar, så att det kan läsas
// tillbaka in i formuläret och tolkas om vid godkännandet.
export function utkastSomBolagsrad(utkast) {
  if (!utkast) return {};
  const t = tolkaProfil(utkast);
  if (!t.uppgifter) return {};
  return profilKolumner(t.uppgifter, {});
}
