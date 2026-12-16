"use client";

import { useState } from "react";

// Kön över AI-agentens förslag på yrkesområden.
//
// Varje förslag visar vad som står i dag, vad agenten föreslår och citatet den
// stöder sig på. Granskaren kan justera områdena innan godkännandet, så att ett
// nästan rätt förslag inte behöver avvisas och rättas för hand någon annanstans.
export default function YrkesomradesKo({ forslag, omraden }) {
  const [kvar, setKvar] = useState(forslag);
  const [valda, setValda] = useState(() => Object.fromEntries(forslag.map((f) => [f.id, f.forslag])));
  const [arbetar, setArbetar] = useState(null);
  const [fel, setFel] = useState("");
  const [besked, setBesked] = useState("");

  function vaxla(id, omrade) {
    setValda((v) => {
      const nu = v[id] || [];
      return { ...v, [id]: nu.includes(omrade) ? nu.filter((o) => o !== omrade) : [...nu, omrade] };
    });
  }

  async function skicka(payload) {
    const res = await fetch("/api/admin/yrkesomraden", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const svar = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(svar.error || "Något gick fel. Försök igen.");
    return svar;
  }

  async function besluta(f, atgard) {
    setArbetar(f.id);
    setFel("");
    try {
      await skicka({ forslagId: f.id, atgard, omraden: valda[f.id] || [] });
      setKvar((prev) => prev.filter((rad) => rad.id !== f.id));
      setBesked(
        atgard === "godkann"
          ? `${f.companies?.name}: områdena är sparade.`
          : `${f.companies?.name}: förslaget är avvisat och områdena står kvar som de var.`
      );
    } catch (e) {
      setFel(e.message);
    } finally {
      setArbetar(null);
    }
  }

  async function korNu() {
    setArbetar("kor");
    setFel("");
    try {
      const s = await skicka({ atgard: "kor" });
      setBesked(
        `${s.granskade} bolag granskade: ${s.ko} nya förslag i kön, ${s.tillampa} skrivna direkt, ` +
          `${s.ingen} utan ändring${s.misslyckad ? `, ${s.misslyckad} misslyckades` : ""}. Ladda om sidan för att se dem.`
      );
    } catch (e) {
      setFel(e.message);
    } finally {
      setArbetar(null);
    }
  }

  return (
    <div>
      <div className="admin-panel admin-panelrad">
        <p style={{ margin: 0, fontSize: 14 }}>
          {kvar.length ? `${kvar.length} förslag väntar på beslut.` : "Inga förslag väntar på beslut."}
        </p>
        <button type="button" className="btn btn-ghost" disabled={arbetar !== null} onClick={korNu}>
          {arbetar === "kor" ? "Granskar…" : "Granska nästa omgång nu"}
        </button>
      </div>

      {fel && <p style={{ color: "var(--color-error)", fontSize: 13 }}>{fel}</p>}
      {besked && <p style={{ color: "var(--color-success)", fontSize: 13 }}>{besked}</p>}

      {kvar.map((f) => {
        const b = f.companies || {};
        const egna = b.claimed || (b.klassificering_harledd === false && f.nuvarande.length > 0);
        return (
          <div className="admin-panel" key={f.id} style={{ marginBottom: 18 }}>
            <h3 className="admin-h3" style={{ marginTop: 0 }}>
              <a href={`/bolag/${b.slug || f.company_id}`} target="_blank" rel="noreferrer">
                {b.name}
              </a>
            </h3>
            <p style={{ fontSize: 13, color: "var(--color-muted)", margin: "0 0 14px" }}>
              {b.city} · id {f.company_id} · säkerhet {f.sakerhet}
              {egna ? " · områdena är bolagets egna eller handgranskade" : " · områdena är härledda"}
              {!f.ar_bemanningsbolag && <span className="ansokan-flagga varning">troligen inte bemanningsbolag</span>}
            </p>

            <div className="side-fact">
              <span className="k">I dag</span>
              <span className="v">{f.nuvarande.length ? f.nuvarande.join(", ") : "Inga områden"}</span>
            </div>
            <div className="side-fact">
              <span className="k">Agenten</span>
              <span className="v">{f.forslag.length ? f.forslag.join(", ") : "Inga områden"}</span>
            </div>
            {f.belagg && (
              <div className="side-fact">
                <span className="k">Belägg</span>
                <span className="v">”{f.belagg}”</span>
              </div>
            )}
            {f.motivering && (
              <div className="side-fact">
                <span className="k">Motivering</span>
                <span className="v">{f.motivering}</span>
              </div>
            )}

            <details style={{ marginTop: 12 }}>
              <summary style={{ fontSize: 13.5, cursor: "pointer" }}>
                Justera områden ({(valda[f.id] || []).length} valda)
              </summary>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "6px 16px", marginTop: 10 }}>
                {omraden.map((o) => (
                  <label key={o} style={{ fontSize: 13.5, display: "flex", gap: 6, alignItems: "center" }}>
                    <input
                      type="checkbox"
                      checked={(valda[f.id] || []).includes(o)}
                      onChange={() => vaxla(f.id, o)}
                    />
                    {o}
                  </label>
                ))}
              </div>
            </details>

            <div className="admin-knappar" style={{ marginTop: 14 }}>
              <button
                type="button"
                className="btn"
                disabled={arbetar !== null}
                onClick={() => besluta(f, "godkann")}
              >
                Spara {(valda[f.id] || []).length ? "valda områden" : "utan områden"}
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                disabled={arbetar !== null}
                onClick={() => besluta(f, "avvisa")}
              >
                Behåll som det är
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
