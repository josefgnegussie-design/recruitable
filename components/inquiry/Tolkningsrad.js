"use client";

import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { detaljEtiketter } from "@/lib/forfraganDetaljer";
import { skickaSokHandelse } from "@/lib/sokId";

// Tolkningen från AI-sökfältet, överst i träfflistan. Varje del går att ta
// bort, hela filtret går att ändra, och en tumme säger om tolkningen stämde.
// Allt det loggas mot sökningen (lib/aiSokLogg.js), så att det går att se hur
// ofta tolkningen behöver rättas.
//
// Yrkesområde, tjänst och ort styr träfflistan och tas bort via adressen, så
// att listan hämtas om. Antal och start styr bara förfrågan och tas bort i
// formulärets eget tillstånd.
export default function Tolkningsrad({ filters, behov, onRensaDetalj, andraHref }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const sokId = filters.sok;
  const lagringsnyckel = `ai-sok-betyg:${sokId}`;
  // Ett betyg som redan getts i den här fliken, så att tummen inte frågar igen
  // efter en omladdning. På servern finns inget, därav 0.
  const sparat = useSyncExternalStore(
    () => () => {},
    () => {
      try {
        return Number(sessionStorage.getItem(lagringsnyckel)) || 0;
      } catch {
        return 0;
      }
    },
    () => 0
  );
  const [nytt, setBetyg] = useState(0);
  const betyg = nytt || sparat;

  function taBortFilter(...param) {
    skickaSokHandelse(sokId, "andrad");
    const p = new URLSearchParams(searchParams.toString());
    for (const n of param) p.delete(n);
    router.push(`${pathname}?${p.toString()}`);
  }

  function taBortDetalj(falt) {
    skickaSokHandelse(sokId, "andrad");
    onRensaDetalj(falt);
  }

  function satt(v) {
    setBetyg(v);
    skickaSokHandelse(sokId, "betyg", v);
    try {
      sessionStorage.setItem(lagringsnyckel, String(v));
    } catch {
      // Se ovan.
    }
  }

  const delar = [
    // Det andra området gäller bara tillsammans med det första, så båda tas
    // bort med det första. Det andra kan tas bort för sig.
    filters.omrade && { nyckel: "omrade", text: filters.omrade, ta: () => taBortFilter("omrade", "omrade2") },
    filters.omrade &&
      filters.omrade2 && { nyckel: "omrade2", text: `+ ${filters.omrade2}`, ta: () => taBortFilter("omrade2") },
    // Utan orten gäller inte heller närområdet runt den.
    filters.ort && { nyckel: "ort", text: filters.ort, ta: () => taBortFilter("ort", "radie") },
    filters.ort &&
      filters.radie > 0 && { nyckel: "radie", text: `+ ${filters.radie} km runt`, ta: () => taBortFilter("radie") },
    filters.service && { nyckel: "tjanst", text: filters.service, ta: () => taBortFilter("tjanst") },
    ...detaljEtiketter({ antal: Number(behov.antal) || null, start: behov.start }).map((text, i) => {
      const falt = i === 0 && behov.antal ? "antal" : "start";
      return { nyckel: falt, text, ta: () => taBortDetalj(falt) };
    }),
  ].filter(Boolean);

  return (
    <div className="tolkningsrad" aria-label="Så tolkades er sökning">
      <span className="tolkningsrad-rubrik">{filters.ai ? "AI tolkade er text som" : "Er text tolkades som"}</span>
      {delar.length ? (
        delar.map((d) => (
          <span className="tolkningsdel" key={d.nyckel}>
            {d.text}
            <button type="button" onClick={d.ta} aria-label={`Ta bort ${d.text}`} title="Ta bort">
              ×
            </button>
          </span>
        ))
      ) : (
        <span className="tolkningsrad-tom">alla bolag, utan filter</span>
      )}
      <Link className="tolkningsrad-andra" href={andraHref} onClick={() => skickaSokHandelse(sokId, "andrad")}>
        Ändra
      </Link>
      {sokId && (
        <span className="tolkningsrad-betyg">
          {betyg ? (
            <span>{betyg > 0 ? "Tack!" : "Tack. Ta bort det som inte stämmer, eller ändra filtret."}</span>
          ) : (
            <>
              Stämmer det?
              <button type="button" onClick={() => satt(1)} aria-label="Ja, tolkningen stämmer">
                👍
              </button>
              <button type="button" onClick={() => satt(-1)} aria-label="Nej, tolkningen stämmer inte">
                👎
              </button>
            </>
          )}
        </span>
      )}
    </div>
  );
}
