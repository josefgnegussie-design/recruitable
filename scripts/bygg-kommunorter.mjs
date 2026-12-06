#!/usr/bin/env node
// Bygger uppslaget postort → kommun ur GeoNames öppna data (CC BY 4.0).
//
// Varför: registrets bolag har sin postort som ort, inte sin kommun. 591 bolag
// står på "Stockholm", men ytterligare ett par hundra i Stockholms kommun står
// på Bromma, Hägersten, Kista, Spånga, Johanneshov och så vidare. Sökfiltret och
// AI-sökfältet väljer ort ur kommunlistan, och en sökning på Stockholm missade
// därför alla dem. Med uppslaget räknas varje postort till sin kommun.
//
// En postort som spänner över flera kommuner räknas till den där flest av dess
// postnummer ligger. Postorter som heter som en kommun hör alltid till den, och
// behöver därför inte stå med i filen.
//
// Körs: node scripts/bygg-kommunorter.mjs
//   eller, med en redan nedladdad fil: node scripts/bygg-kommunorter.mjs SE.txt
//   (GeoNames SE.txt, tabbseparerad, eller samma data som CSV med samma
//   kolumnordning)

import { readFile, writeFile } from "node:fs/promises";
import { hamtaGeonames, radTillPost } from "./geonames.mjs";
import { REGION_MAP } from "../lib/taxonomy.js";

const UT = new URL("../lib/data/kommunorter.json", import.meta.url);

// GeoNames stavar några kommuner annorlunda än kommunlistan.
const KOMMUNNAMN = { Malung: "Malung-Sälen" };

// GeoNames saknar kommun för Sigtunas och Upplands-Bros postorter och har fel
// kommun för några i Kinda och Ydre. Rättat för hand; går före datan.
const KOMPLETTERING = {
  Märsta: "Sigtuna",
  Rosersberg: "Sigtuna",
  Arlandastad: "Sigtuna",
  "Stockholm-Arlanda": "Sigtuna",
  Kungsängen: "Upplands-Bro",
  Bro: "Upplands-Bro",
  Kisa: "Kinda",
  Rimforsa: "Kinda",
  Horn: "Kinda",
  Österbymo: "Ydre",
};

async function lasRader() {
  const fil = process.argv[2];
  if (!fil) {
    console.log("Hämtar postnummerdata från GeoNames...");
    return (await hamtaGeonames()).split("\n");
  }
  const text = await readFile(fil, "utf-8");
  // CSV-varianten har ett rubrikrad och komma i stället för tabb.
  return text
    .split("\n")
    .filter((r) => r.trim() && !r.startsWith("country_code"))
    .map((r) => (r.includes("\t") ? r : r.split(",").join("\t")));
}

async function main() {
  const kommuner = new Set(Object.values(REGION_MAP).flat());
  const rader = await lasRader();

  // postort → (kommun → antal postnummer)
  const perPostort = new Map();
  for (const rad of rader) {
    const post = radTillPost(rad);
    if (!post?.kommun) continue;
    const kommun = KOMMUNNAMN[post.kommun] ?? post.kommun;
    if (!kommuner.has(kommun)) continue;
    // Enstaka postorter står med versaler ("STOCKHOLM").
    const postort =
      post.postort === post.postort.toUpperCase()
        ? post.postort.charAt(0) + post.postort.slice(1).toLowerCase()
        : post.postort;
    const m = perPostort.get(postort) ?? new Map();
    m.set(kommun, (m.get(kommun) ?? 0) + 1);
    perPostort.set(postort, m);
  }

  const uppslag = {};
  for (const [postort, m] of [...perPostort].sort(([a], [b]) => a.localeCompare(b, "sv"))) {
    if (kommuner.has(postort)) continue;
    const [kommun] = [...m].sort((a, b) => b[1] - a[1])[0];
    uppslag[postort] = kommun;
  }
  Object.assign(uppslag, KOMPLETTERING);

  const ut = {
    kalla: "GeoNames (CC BY 4.0), https://download.geonames.org/export/zip/",
    byggd: new Date().toISOString().slice(0, 10),
    postortTillKommun: uppslag,
  };
  await writeFile(UT, JSON.stringify(ut, null, 0), "utf-8");
  console.log(`${Object.keys(uppslag).length} postorter knutna till sin kommun. Sparat till lib/data/kommunorter.json`);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
