// Postort ↔ kommun. ENDAST SERVERSIDAN — datafilen byggs av
// scripts/bygg-kommunorter.mjs ur GeoNames (CC BY 4.0).
//
// Registrets bolag står på sin postort (Bromma, Kista, Västra Frölunda), medan
// sökfiltret och AI-sökfältet väljer ort ur kommunlistan (Stockholm, Göteborg).
// Utan uppslaget hittade en sökning på Stockholm bara bolag vars postort råkar
// heta Stockholm.

import data from "@/lib/data/kommunorter.json";
import { kanoniskOrt } from "@/lib/helpers";

const POSTORT_TILL_KOMMUN = data.postortTillKommun;

let perKommun = null;
let perPostortLower = null;

function byggIndex() {
  perKommun = new Map();
  perPostortLower = new Map();
  for (const [postort, kommun] of Object.entries(POSTORT_TILL_KOMMUN)) {
    if (!perKommun.has(kommun)) perKommun.set(kommun, []);
    perKommun.get(kommun).push(postort);
    perPostortLower.set(postort.toLowerCase(), kommun);
  }
}

// Kommunen en ort ligger i, eller "" om den inte går att avgöra. En kommun
// svarar med sig själv. Tål gemener och mellanslag runt namnet.
export function kommunFor(ort) {
  const kanonisk = kanoniskOrt(ort);
  if (kanonisk) return kanonisk;
  if (typeof ort !== "string" || !ort.trim()) return "";
  if (!perPostortLower) byggIndex();
  return perPostortLower.get(ort.trim().toLowerCase()) ?? "";
}

// Postorterna i en kommun, kommunens eget namn först. En ort som inte är en
// kommun svarar med bara sig själv, så att anroparen kan använda svaret rakt av.
export function orterIKommun(ort) {
  const kanonisk = kanoniskOrt(ort);
  if (!kanonisk) return ort ? [ort] : [];
  if (!perKommun) byggIndex();
  return [kanonisk, ...(perKommun.get(kanonisk) ?? [])];
}
