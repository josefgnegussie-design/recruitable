// Följdfrågan i AI-sökfältet. Saknar tolkningen yrkesområde eller ort frågar
// fältet hellre än gissar: en sökning utan ort visar annars bolag i hela
// landet, med Stockholm överst, och en utan yrkesområde alla bolag på orten.
//
// Svaret kompletterar tolkningen i webbläsaren och skickas tillbaka till
// /api/ai-sok, som då inte tolkar texten en gång till. Därför prövas varje
// värde här mot taxonomin innan det används, precis som modellens svar.

import { YRKESOMRADEN, GILTIGA_TJANSTER } from "@/lib/taxonomy";
import { kommunFor } from "@/lib/kommuner";
import { giltigStart, tolkaAntal } from "@/lib/forfraganDetaljer";

const OMRADEN = Object.keys(YRKESOMRADEN);

// ENDAST SERVERSIDAN — orten slås upp bland postorterna (lib/kommuner.js).

// De orter flest söker på, som snabbval. Andra orter skrivs in.
export const VANLIGA_ORTER = ["Stockholm", "Göteborg", "Malmö", "Uppsala"];

// Text som uttryckligen säger att orten inte spelar roll.
const HELA_LANDET = /\b(hela (sverige|landet)|var som helst|distans|remote|på distans|rikstäckande|oavsett ort)\b/i;

// Det första som saknas, eller null. Yrkesområdet först: det avgör mest vilka
// bolag som passar.
export function vadSaknas(text, { omrade, ort }) {
  if (!omrade) return "omrade";
  if (!ort && !HELA_LANDET.test(text)) return "ort";
  return null;
}

export function fragaFor(falt) {
  if (falt === "omrade") {
    return { falt, text: "Inom vilket yrkesområde?", forslag: OMRADEN, hoppa: "Alla yrkesområden" };
  }
  return { falt, text: "Vilken ort gäller det?", forslag: VANLIGA_ORTER, hoppa: "Hela Sverige" };
}

// En tolkning som kommer tillbaka från webbläsaren, prövad värde för värde.
// Ett okänt värde blir tomt, aldrig ett filter utan träffar. besvarade är de
// fält besökaren redan svarat på (eller hoppat över), så att samma fråga inte
// kommer igen.
export function provaTolkning(t) {
  const v = t && typeof t === "object" ? t : {};
  return {
    omrade: OMRADEN.includes(v.omrade) ? v.omrade : "",
    omradeAlt: OMRADEN.includes(v.omradeAlt) ? v.omradeAlt : "",
    tjanst: GILTIGA_TJANSTER.has(v.tjanst) ? v.tjanst : "",
    ort: (typeof v.ort === "string" && kommunFor(v.ort)) || "",
    antal: tolkaAntal(v.antal),
    start: giltigStart(v.start) ? v.start : "",
  };
}

export function provaBesvarade(v) {
  return Array.isArray(v) ? v.filter((f) => f === "omrade" || f === "ort") : [];
}
