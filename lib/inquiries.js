export const INQUIRIES_PAGE_SIZE = 50;

// Förnamnet ur ett fullständigt namn. Räcker för att skriva "Anna söker en
// lagerchef" utan att lämna ut vem Anna är.
export function fornamn(heltNamn) {
  return String(heltNamn || "").trim().split(/\s+/)[0] || "";
}

// Bolagets meddelande till kunden när de svarar på en förfrågan.
//
// Taket räknas i ord och inte i tecken, eftersom ord är det en människa räknar
// när den skriver. Samma funktion används av räknaren i formuläret och av
// valideringen i routen — ett tak som räknas olika på de två ställena blir ett
// formulär som säger "28 ord" om något servern avvisar.
export const MAX_ORD_I_SVAR = 30;

export function raknaOrd(text) {
  const rensad = String(text || "").trim();
  return rensad ? rensad.split(/\s+/).length : 0;
}

export function giltigtSvarsmeddelande(text) {
  if (text === undefined || text === null || text === "") return true;
  if (typeof text !== "string") return false;
  return text.length <= 400 && raknaOrd(text) <= MAX_ORD_I_SVAR;
}

// Vad ett bolag får se av en förfrågan innan de accepterat den.
//
// Betalningen är knuten till leaden, inte till profilen. Allt som räcker för att
// hitta kunden på egen hand är därför låst tills förfrågan accepterats — annars
// läser bolaget förfrågan, slår upp kunden och ringer förbi oss, och vi har gett
// bort det enda vi tar betalt för.
//
// Kundens BOLAGSNAMN och ORT var det som läckte, och ett bolagsnamn är i
// praktiken hela kontaktuppgiften. Kvar syns behovet — vad de söker och var
// uppdraget ligger — plus förnamn och roll, så att bolaget kan bedöma om leaden
// är värd något innan de betalar för den.
//
// Uppdragets ort (inq.city/region) är INTE kundens ort: den säger var arbetet
// ska utföras och är en del av behovet. Utan den kan ett Malmöbolag inte avgöra
// om uppdraget ligger i Kiruna, och accepterar i blindo.
//
// Att förfrågan överhuvudtaget syns förutsätter redan att Recruitable godkänt
// den (moderation_status i RLS-policyerna) — bolag ser aldrig omodererade
// förfrågningar. Delad mellan den initiala SSR-sidan och API-routen som hämtar
// fler sidor, så redigeringen aldrig kan glömmas bort på ena stället.
// Upphandlingen som ett visst bolag får se. Arbetsställenas gatuadresser hålls
// inne till accept, och av närheten lämnas bara bolagets egen rad ut: de andra
// raderna skulle visa vilka fler bolag som bjudits in.
export function upphandlingForBolag(u, unlocked, companyId) {
  if (!u) return null;
  const { narhet, ...resten } = u;
  const ut = { ...resten, narhet: narhet?.[companyId] ?? null };
  if (!unlocked && Array.isArray(ut.arbetsstallen)) {
    ut.arbetsstallen = ut.arbetsstallen.map((a) => ({ ...a, adress: null }));
  }
  return ut;
}

// Upplåst = bolaget har betalat för leaden (upplast_at), eller accepterade den
// innan krediterna fanns. Ett bolag som låst upp och sedan tackar nej behåller
// kontaktuppgifterna — de är betalda.
export function arUpplast(row) {
  return row.status === "accepted" || Boolean(row.upplast_at);
}

export function mapInquiryRow(row) {
  const unlocked = arUpplast(row);
  const inq = row.inquiries;
  return {
    recipientId: row.id,
    receivedAt: row.created_at,
    status: row.status,
    unlocked,

    // Behovet — syns alltid.
    description: inq.description,
    search_role: inq.search_role,
    focus_area: inq.focus_area,
    service: inq.service,
    // Null när migration_antal_start.sql inte körts.
    antal_personer: inq.antal_personer ?? null,
    start_tid: inq.start_tid ?? null,
    city: inq.city,
    region: inq.region,
    // En inbjudan från Upphandling: arbetsställen, yrkesområden, kompetenser,
    // krav, avtalstid, volym och tidplan. Syns före accept, utom arbetsställenas
    // gatuadresser: en adress pekar ofta ut köparen lika tydligt som namnet.
    // Null när migration_upphandling_inbjudan.sql inte körts.
    upphandling: upphandlingForBolag(inq.upphandling, unlocked, row.company_id),

    // Vem som frågar, så mycket som går utan att peka ut dem.
    requester_first_name: fornamn(inq.requester_name),
    requester_role: inq.requester_role,

    // Låst till efter accept. Null och inte utelämnat, så att klienten kan
    // skilja "inte upplåst" från "fanns inte".
    requester_company: unlocked ? inq.requester_company : null,
    requester_city: unlocked ? inq.requester_city : null,
    requester_name: unlocked ? inq.requester_name : null,
    requester_email: unlocked ? inq.requester_email : null,
    requester_phone: unlocked ? inq.requester_phone : null,
    requester_website: unlocked ? inq.requester_website : null,
  };
}
