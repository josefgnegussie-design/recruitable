// Rangordningen av träfflistan i förfrågningsguiden.
//
// Tidigare sorterades träffarna på namn, och guiden förvalde de tio första. En
// sökning på Stockholm gav 598 träffar, listan visade de hundra första i
// bokstavsordning och förvalde "08 Täby AB", "10 Ton Rekrytering" och så vidare
// — bolag efter ungefär F syntes aldrig, hur väl de än passade.
//
// Ordningen bygger nu bara på uppgifter som går att förklara för köparen, och
// som står på kortet: var bolaget finns, om det självt angett yrkesområdet, om
// det kan svara via Recruitable och om profilen är komplett. Ingen betalar för
// sin placering. Bolag som är lika i allt detta blandas, men på samma sätt hela
// dagen, så att namnet inte avgör och listan inte hoppar runt vid en omladdning.
//
// Texten om sorteringen i guiden (components/inquiry/InquiryWizard.js) och
// svaret på Om oss beskriver de här stegen. Ändras de ska texterna ses över.

// Ordningen avgörs steg för steg, som i en ordbok: först orten, och bara bland
// bolag som är lika där avgör nästa steg, och så vidare. Det gör ordningen lätt
// att förklara — ett bolag med säte på orten hamnar alltid före ett som bara har
// kontor där — vilket en sammanvägd poäng inte hade gjort.
//
//   1. Orten: säte på orten före kontor eller adress där.
//   2. Yrkesområde och tjänst som bolaget självt angett, före sådana som
//      härletts ur verksamhetsbeskrivningen hos Bolagsverket.
//   3. Svarar via Recruitable: bolaget har tagit över profilen och får
//      förfrågan direkt. Övriga får den inte förrän de aktiverat sig.
//   4. Auktorisation och kollektivavtal, ett steg för vardera.
//   5. Komplett profil, med en skriven beskrivning.
//   6. Därefter dagens blandning.
export const STEG = [
  (s) => (s.paOrten === "huvudort" ? 2 : s.paOrten === "kontor" ? 1 : 0),
  (s) => (s.egenUppgift ? 1 : 0),
  (s) => (s.svarar ? 1 : 0),
  (s) => (s.auktorisation ? 1 : 0) + (s.kollektivavtal ? 1 : 0),
  (s) => (s.komplett ? 1 : 0),
];

// Kolumnerna rangordningen behöver, och inget mer. Hela registret kan passera
// här vid en bred sökning, så raderna ska vara små.
export const RANGKOLUMNER = "id, city, claimed, klassificering_harledd, auktorisation, ka, description";

function lika(a, b) {
  return String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase();
}

// Varför bolaget hamnar där det hamnar. Samma uppgifter visas på kortet.
//
// orter är kommunens postorter (lib/kommuner.js). Ett bolag i Bromma har sitt
// säte i Stockholms kommun och räknas som på orten vid en sökning på Stockholm.
export function skalTill(rad, { omrade = "", tjanst = "", ort = "", orter = [] } = {}) {
  const harFilterPaKlassning = Boolean(omrade || tjanst);
  const sateHar = lika(rad.city, ort) || orter.some((o) => lika(rad.city, o));
  return {
    paOrten: ort ? (sateHar ? "huvudort" : "kontor") : null,
    // Bara meningsfullt när köparen sökt på yrkesområde eller tjänst: då vet
    // vi att träffen bygger på bolagets egen uppgift och inte en gissning.
    egenUppgift: harFilterPaKlassning && rad.klassificering_harledd === false,
    svarar: Boolean(rad.claimed),
    auktorisation: (rad.auktorisation ?? []).length > 0,
    kollektivavtal: Boolean(rad.ka),
    komplett: Boolean(rad.description),
  };
}

export function jamfor(a, b) {
  for (const steg of STEG) {
    const skillnad = steg(b.skal) - steg(a.skal);
    if (skillnad) return skillnad;
  }
  return a.slump - b.slump || a.id - b.id;
}

// Dagens datum i svensk tid, så att blandningen byter vid midnatt här och inte
// vid midnatt UTC.
export function dagensNyckel(nu = new Date()) {
  return nu.toLocaleDateString("sv-SE", { timeZone: "Europe/Stockholm" });
}

// FNV-1a. Inget kryptografiskt behov: bara en jämn och upprepbar blandning.
function blanda(id, dag) {
  let h = 0x811c9dc5;
  const text = `${dag}:${id}`;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

// Rader in, rader ut i ordning, var och en med sina skäl.
export function rangordna(rader, filter = {}, dag = dagensNyckel()) {
  return rader
    .map((rad) => {
      return { id: rad.id, skal: skalTill(rad, filter), slump: blanda(rad.id, dag) };
    })
    .sort(jamfor);
}
