// Tolkning utan AI, för när modellen inte går att nå (ingen nyckel, fel hos
// leverantören, timeout). Utan den här skickades besökaren vidare med bara sin
// text, och resultatsidan visade hela registret: en sökning på "montör" gav
// restaurangbemanning överst.
//
// Medvetet enkel och försiktig. Orten känns igen när ett ord (eller två ord i
// följd, "Västra Frölunda") är en kommun eller postort. Yrkesområdet känns igen
// när ett ord ur texten finns i yrkesnamnen under ett område, och bara om ett
// område får fler träffar än alla andra; annars lämnas det tomt.

import { YRKESOMRADEN } from "@/lib/taxonomy";
import { kommunFor } from "@/lib/kommuner";

// Ord som förekommer i många yrkesnamn eller beskrivningar och därför inte
// säger något om området.
const STOPPORD = new Set([
  "till", "inom", "från", "eller", "samt", "söker", "behöver", "personal", "person",
  "personer", "arbete", "arbetare", "jobb", "snarast", "start", "erfarenhet", "övriga",
  "övrig", "anställa", "rekrytera", "bemanning", "konsult", "konsulter", "heltid", "deltid",
]);

// Ordformen utan vanliga ändelser, så att "sjuksköterska" möter
// "sjuksköterskor" och "kockar" möter "kockar och kallskänkor".
function stam(ord) {
  return ord.length > 6 ? ord.replace(/(orna|arna|erna|or|ar|er|na|a|e)$/u, "") : ord;
}

// Per område: områdesnamnets ord och varje yrkes ord, som stammar.
let ordPerOmrade = null;
function byggOrd() {
  const tillOrd = (t) => [...new Set(t.toLowerCase().split(/[^\p{L}]+/u).filter((o) => o.length >= 4).map(stam))];
  ordPerOmrade = Object.entries(YRKESOMRADEN).map(([omrade, yrken]) => ({
    omrade,
    namn: tillOrd(omrade),
    yrken: yrken.map(tillOrd),
  }));
}

function delaOrd(text) {
  return String(text || "")
    .toLowerCase()
    .split(/[^\p{L}-]+/u)
    .filter(Boolean);
}

// Kommuner och postorter som också är vanliga ord ("mark", "vara", "berg")
// räknas bara efter en preposition: "markarbetare i Mark", inte "bygg och mark".
const PREPOSITIONER = new Set(["i", "på", "vid", "nära", "runt", "kring", "utanför", "inom"]);
const VANLIGA_ORD = new Set(["mark", "vara", "berg", "bro", "kil", "sala", "nora", "ale", "eda", "mora", "flen", "hjo", "habo", "boden", "lund", "tierp", "gnosjö"]);

function hittaOrt(ord) {
  for (let i = 0; i < ord.length; i++) {
    const efterPreposition = i > 0 && PREPOSITIONER.has(ord[i - 1]);
    if (i + 1 < ord.length) {
      const tva = kommunFor(`${ord[i]} ${ord[i + 1]}`);
      if (tva) return tva;
    }
    if (ord[i].length < 3) continue;
    const ett = kommunFor(ord[i]);
    if (!ett) continue;
    // En postort som inte är en kommun ("Kista") kräver också prepositionen,
    // eftersom listan rymmer drygt tusen små orter.
    const arKommun = ett.toLowerCase() === ord[i];
    if (efterPreposition || (arKommun && !VANLIGA_ORD.has(ord[i]))) return ett;
  }
  return "";
}

// "montör" finns i "fordonsmontörer", "kockar" börjar med "kock".
function passar(sokord, yrkesord) {
  return yrkesord.includes(sokord) || (yrkesord.length >= 5 && sokord.startsWith(yrkesord));
}

// Poäng per område: ett per yrke som ordet finns i, tre om ordet finns i
// områdets eget namn ("bygg", "lager", "restaurang"). Flest yrken vinner, så
// "montör" blir industri (sex montörsyrken) och inte bygg (två).
function hittaOmrade(ord) {
  if (!ordPerOmrade) byggOrd();
  const sokord = ord.filter((o) => o.length >= 4 && !STOPPORD.has(o)).map(stam);
  if (!sokord.length) return "";
  const poang = ordPerOmrade
    .map(({ omrade, namn, yrken }) => {
      let p = 0;
      for (const s of sokord) {
        if (namn.some((y) => passar(s, y))) p += 3;
        p += yrken.filter((ordIYrke) => ordIYrke.some((y) => passar(s, y))).length;
      }
      return { omrade, poang: p };
    })
    .sort((a, b) => b.poang - a.poang);
  const [forsta, andra] = poang;
  return forsta.poang > 0 && forsta.poang > (andra?.poang ?? 0) ? forsta.omrade : "";
}

export function tolkaEnkelt(text) {
  const ord = delaOrd(text);
  return { omrade: hittaOmrade(ord), tjanst: "", ort: hittaOrt(ord) };
}
