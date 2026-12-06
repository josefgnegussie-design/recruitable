// Kommunerna runt en ort. ENDAST SERVERSIDAN — läser postnummerregistret.
//
// En liten kommun har ofta för få bolag för en smal sökning: Partille har sju
// bolag i registret och inget av dem inom lager. Tidigare släppte AI-sökfältet
// då orten helt, och en sökning i Partille visade bolag i Stockholm överst.
// Närområdet (Göteborg, Mölndal, Lerum) är ett mycket bättre svar.
//
// Avståndet räknas mellan kommunernas huvudorter, med punkten för den postort
// som heter som kommunen. Saknas en sådan (Ale, Mark, Lekeberg) används den
// första av kommunens postorter som har en punkt.

import { allRegionCities, distanceKm, kanoniskOrt } from "@/lib/helpers";
import { koordinatForOrt } from "@/lib/postnummer";
import { orterIKommun } from "@/lib/kommuner";

// Radierna sökningen vidgas i, i ordning. Bara dessa värden godtas i adressen.
export const NARRADIER = [25, 50, 100];

export function tolkaRadie(v) {
  const n = Number(v);
  return NARRADIER.includes(n) ? n : 0;
}

let punkter = null;

function kommunPunkter() {
  if (punkter) return punkter;
  punkter = new Map();
  for (const kommun of allRegionCities()) {
    const punkt = orterIKommun(kommun)
      .map((o) => koordinatForOrt(o))
      .find(Boolean);
    if (punkt) punkter.set(kommun, punkt);
  }
  return punkter;
}

// Kommunerna inom km från orten, närmast först och orten själv överst, som
// [{ kommun, km }]. En ort som inte är en kommun, eller saknar punkt, svarar
// med en tom lista.
export function kommunerInom(ort, km) {
  const kommun = kanoniskOrt(ort);
  const alla = kommunPunkter();
  const fran = kommun && alla.get(kommun);
  if (!fran) return [];
  const svar = [];
  for (const [namn, b] of alla) {
    const avstand = namn === kommun ? 0 : distanceKm(fran.lat, fran.lng, b.lat, b.lng);
    if (avstand <= km) svar.push({ kommun: namn, km: Math.round(avstand) });
  }
  return svar.sort((x, y) => x.km - y.km || x.kommun.localeCompare(y.kommun, "sv"));
}

// Varje postort i närområdet med avståndet till orten, för rangordningen.
export function postorterInom(ort, km) {
  const avstand = new Map();
  for (const { kommun, km: k } of kommunerInom(ort, km)) {
    for (const postort of orterIKommun(kommun)) {
      if (!avstand.has(postort)) avstand.set(postort, k);
    }
  }
  return avstand;
}
