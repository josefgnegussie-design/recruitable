"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { detaljEtiketter } from "@/lib/forfraganDetaljer";
import { allRegionCities } from "@/lib/helpers";

const MAX_TECKEN = 350;

const EXEMPEL = [
  "Ekonomichef i Malmö",
  "Undersköterskor till sommaren",
  "IT-konsult, Stockholm",
];

// Exemplen som byts i fältet medan det är tomt. De visar det som tolkningen
// klarar: antal, yrke, ort, start och krav i samma mening.
const ROTERANDE = [
  "3 svetsare i Trollhättan från mars",
  "Två lagerarbetare i Göteborg med truckkort, start i januari",
  "Sjuksköterska till vårdcentral i Uppsala, snarast",
  "Rekrytera en controller i Malmö",
  "10 personer till plock och pack i Jönköping över sommaren",
  "Systemutvecklare på konsultbasis i Stockholm",
  "Kockar till restaurang i Linköping från april",
];
const BYT_EXEMPEL_MS = 3500;

// AI-sökfältet. Besökaren skriver med egna ord, /api/ai-sok tolkar texten till
// kvickfiltrets värden (yrkesområde, tjänst, ort, antal, start) och besökaren
// skickas vidare. Tolkningen visas kort som etiketter innan sidbytet, så att det
// syns vad sökningen bygger på.
//
// lage:
//   "start"       startsidan, stor, till Rekryteras resultatsida
//   "rekrytera"   Rekrytera, kompakt, till samma resultatsida
//
// Fältet finns medvetet inte på Upphandling: där väljer köparen yrkesområden,
// orter och krav i formuläret.
export default function AiSok({ lage = "start" }) {
  const kompakt = lage !== "start";
  const router = useRouter();
  const [text, setText] = useState("");
  const [laddar, setLaddar] = useState(false);
  const [tolkat, setTolkat] = useState(null);
  const [fel, setFel] = useState("");
  const [exempel, setExempel] = useState(0);
  // Följdfrågan när tolkningen saknar yrkesområde eller ort (lib/foljdfraga.js):
  // { fraga, tolkning, ai, besvarade }.
  const [foljd, setFoljd] = useState(null);
  const [egenOrt, setEgenOrt] = useState("");

  // Byt exempel i fältet medan det är tomt. Den som föredrar mindre rörelse
  // får det första exemplet hela tiden.
  useEffect(() => {
    if (text) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const id = setInterval(() => setExempel((i) => (i + 1) % ROTERANDE.length), BYT_EXEMPEL_MS);
    return () => clearInterval(id);
  }, [text]);

  async function sok(e) {
    e?.preventDefault();
    const beskrivning = text.trim();
    if (!beskrivning) {
      setFel("Beskriv kortfattat vad ni söker.");
      return;
    }
    setFoljd(null);
    await skicka({ text: beskrivning });
  }

  // Svar på följdfrågan. Ett tomt värde betyder att besökaren hoppade över.
  async function svara(varde) {
    if (!foljd) return;
    const { fraga, tolkning, ai, besvarade } = foljd;
    setEgenOrt("");
    await skicka({
      text: text.trim(),
      tolkning: { ...tolkning, [fraga.falt]: varde },
      besvarade: [...besvarade, fraga.falt],
      ai,
    });
  }

  async function skicka(body) {
    const beskrivning = body.text;
    setFel("");
    setLaddar(true);

    let svar = { omrade: "", tjanst: "", ort: "" };
    try {
      const res = await fetch("/api/ai-sok", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (res.status === 429) {
        setFel(data.error || "För många sökningar. Försök igen om en stund.");
        setLaddar(false);
        return;
      }
      if (res.ok && data.fraga) {
        setFoljd({ fraga: data.fraga, tolkning: data.tolkning, ai: data.tolkad, besvarade: data.besvarade ?? [] });
        setLaddar(false);
        return;
      }
      if (res.ok) svar = data;
    } catch {
      // Nätverksfel: sök ändå, med bara texten.
    }
    setFoljd(null);

    const params = new URLSearchParams({ beskrivning: beskrivning.slice(0, MAX_TECKEN) });
    const mal = "/rekrytera/resultat";
    if (svar.omrade) params.set("omrade", svar.omrade);
    // Rollen hör till två yrkesområden och sökningen gäller båda.
    if (svar.omrade && svar.omrade2) params.set("omrade2", svar.omrade2);
    if (svar.tjanst) params.set("tjanst", svar.tjanst);
    if (svar.ort) params.set("ort", svar.ort);
    // Orten hade för få bolag och sökningen vidgades till närområdet.
    if (svar.ort && svar.radie) params.set("radie", String(svar.radie));
    if (svar.antal) params.set("antal", String(svar.antal));
    if (svar.start) params.set("start", svar.start);
    // Talar om för förfrågan att värdena kommer från AI:n, så att de markeras
    // som förifyllda tills köparen ändrar dem.
    if (svar.tolkad) params.set("ai", "1");
    // Kopplar resultatsidans tumme, ändringar och en skickad förfrågan till
    // den loggade sökningen (lib/aiSokLogg.js).
    if (svar.sokId) params.set("sok", svar.sokId);

    const etiketter = [svar.omrade, svar.omrade && svar.omrade2, svar.ort && (svar.radie ? `${svar.ort} med omnejd` : svar.ort), svar.tjanst, ...detaljEtiketter(svar)].filter(Boolean);
    const url = `${mal}?${params.toString()}`;
    router.prefetch(url);
    if (etiketter.length) {
      setTolkat(etiketter);
      setTimeout(() => router.push(url), 900);
    } else {
      router.push(url);
    }
  }

  return (
    <form className={`ai-sok${kompakt ? " ai-sok-kompakt" : ""}`} onSubmit={sok}>
      <div className={`ai-sok-ruta${text ? " fokus" : ""}`}>
        <label className="ai-sok-topp" htmlFor={`ai-sok-text-${lage}`}>
          Beskriv vad ni söker <span className="ai-sok-tagg">AI</span>
        </label>
        <textarea
          id={`ai-sok-text-${lage}`}
          rows={kompakt ? 1 : 2}
          maxLength={MAX_TECKEN}
          value={text}
          onChange={(e) => {
            setText(e.target.value.slice(0, MAX_TECKEN));
            setFoljd(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) sok(e);
          }}
          placeholder={`T.ex. ${ROTERANDE[exempel].charAt(0).toLowerCase()}${ROTERANDE[exempel].slice(1)}`}
        />
        <div className="ai-sok-rad">
          <span className="ai-sok-hint">
            Skriv med egna ord, vi föreslår bolag som matchar.
          </span>
          <button className="ai-sok-knapp" type="submit" disabled={laddar}>
            {laddar ? "Letar…" : "Visa matchningar →"}
          </button>
        </div>
      </div>
      {fel && <p className="ai-sok-fel" role="alert">{fel}</p>}
      {foljd && !tolkat && (
        <div className="ai-sok-foljd" role="group" aria-label={foljd.fraga.text}>
          <p className="ai-sok-foljd-fraga">{foljd.fraga.text}</p>
          {foljd.fraga.fel && <p className="ai-sok-fel" role="alert">{foljd.fraga.fel}</p>}
          <div className="ai-sok-foljd-val">
            {foljd.fraga.forslag.map((v) => (
              <button key={v} type="button" disabled={laddar} onClick={() => svara(v)}>
                {v}
              </button>
            ))}
            {foljd.fraga.falt === "ort" && (
              <span className="ai-sok-foljd-egen">
                <input
                  list="ai-sok-orter"
                  value={egenOrt}
                  onChange={(e) => setEgenOrt(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      if (egenOrt.trim()) svara(egenOrt.trim());
                    }
                  }}
                  placeholder="Annan ort"
                  aria-label="Annan ort"
                />
                <datalist id="ai-sok-orter">
                  {allRegionCities().map((o) => (
                    <option key={o} value={o} />
                  ))}
                </datalist>
                <button type="button" disabled={laddar || !egenOrt.trim()} onClick={() => svara(egenOrt.trim())}>
                  OK
                </button>
              </span>
            )}
            <button type="button" className="hoppa" disabled={laddar} onClick={() => svara("")}>
              {foljd.fraga.hoppa}
            </button>
          </div>
        </div>
      )}
      {tolkat ? (
        <div className="ai-sok-tolkat" aria-live="polite">
          Tolkat som:
          {tolkat.map((t) => <span key={t} className="t">{t}</span>)}
        </div>
      ) : kompakt || foljd ? null : (
        <div className="ai-sok-exempel">
          <span>Prova:</span>
          {EXEMPEL.map((ex) => (
            <button key={ex} type="button" onClick={() => setText(ex)}>{ex}</button>
          ))}
        </div>
      )}
      {!kompakt && (
        <div className="ai-sok-alt">
          Vill du hellre välja själv? <Link href="/rekrytera">Använd kvickfiltret</Link> · <a href="#sa-funkar-det">Så funkar det</a>
        </div>
      )}
    </form>
  );
}
