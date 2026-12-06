"use client";

import { CompanySurveys, CompanyTags, Faktaruta } from "@/components/CompanyFacts";
import CompanyCities from "@/components/CompanyCities";
import { bolagsUrl } from "@/lib/slug";
import Bildspel from "@/components/Bildspel";

// Varför bolaget står där det står i listan, i samma ordning som sorteringen
// (lib/rangordning.js). Auktorisation, kollektivavtal och beskrivning syns redan
// på kortet och upprepas inte här.
function skalText(r, ort) {
  if (!r) return [];
  const rader = [];
  if (r.paOrten === "huvudort") rader.push("Säte på orten");
  // Orten utskriven: kortet visar bolagets säte, och "STOCKHOLM" med bara
  // "Kontor på orten" under såg ut som ett bolag i fel stad.
  if (r.paOrten === "kontor") rader.push(ort ? `Kontor i ${ort}` : "Kontor på orten");
  if (r.paOrten === "nara") rader.push(`${r.naraOrt}, ${r.avstandKm} km från ${ort}`);
  if (r.egenUppgift) rader.push("Anger själv inriktningen");
  if (r.svarar) rader.push("Svarar via Recruitable");
  return rader;
}

export default function SelectableCompanyCard({ company: c, selected, onToggle, ort = "" }) {
  return (
    <div className={`card selectable${selected ? "" : " excluded"}`} onClick={() => onToggle(c.id)}>
      <div className="card-top">
        <div className="card-ident">
          {c.logo && <img className="card-logo" src={c.logo} alt="" />}
          <div>
            <p className="card-name">{c.name}</p>
            <div className="card-city">
              {c.city.toUpperCase()} · GRUNDAT {c.founded}
            </div>
          </div>
        </div>
        <div className="card-top-right">
          <label className="card-select" onClick={(e) => e.stopPropagation()}>
            <input type="checkbox" checked={selected} onChange={() => onToggle(c.id)} />
          </label>
        </div>
      </div>
      {skalText(c.rangordning, ort).length > 0 && (
        <div className="tag-row card-skal">
          {skalText(c.rangordning, ort).map((t) => (
            <span className={`tag${t === "Svarar via Recruitable" ? " tag-svarar" : ""}`} key={t}>
              {t}
            </span>
          ))}
        </div>
      )}
      <Faktaruta company={c} />
      <CompanyTags services={c.services} focus={c.focus} />
      <CompanyCities cities={c.officeCities} city={c.city} />
      {c.slideshow?.length > 0 && (
        <div className="card-bildspel">
          <Bildspel bilder={c.slideshow} namn={c.name} />
        </div>
      )}
      {/* Visionen sattes förut ut ovillkorligt, så bolag utan vision fick ett
          tomt citattecken-par på kortet. */}
      {c.vision ? (
        <p className="card-vision">&ldquo;{c.vision}&rdquo;</p>
      ) : c.desc ? (
        <p className="card-vision plain">{c.desc}</p>
      ) : null}
      <CompanySurveys surveys={c.surveys} />
      {/* Kortet i sig väljer bolaget. Länken till hela profilen måste därför
          stoppa klicket, annars kryssar man ur bolaget på väg för att läsa om det. */}
      <div className="card-actions">
        <a
          className="card-lank"
          href={bolagsUrl(c)}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => e.stopPropagation()}
        >
          Läs hela profilen ↗
        </a>
      </div>
    </div>
  );
}
