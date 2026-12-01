"use client";

import { useState } from "react";
import { useKrediter } from "@/components/admin/MinaSidorTabs";
import { KREDITPAKET, LAGT_SALDO, kronor, krediterText } from "@/lib/krediter";

function datum(iso) {
  return new Date(iso).toLocaleDateString("sv-SE", { year: "numeric", month: "short", day: "numeric" });
}

// Saldot, paketen och historiken på fliken Krediter. Saldot kommer från
// flikraden (useKrediter), så att det är samma siffra som på fliken och i
// översikten.
export default function KreditPanel({ nastaUtgang, historik, historikSaknas, kanKopa, forfragan }) {
  const { saldo } = useKrediter();
  const [valt, setValt] = useState(null);
  const [fel, setFel] = useState(null);
  const lagt = saldo !== null && saldo < LAGT_SALDO;

  async function kop(paketId) {
    setValt(paketId);
    setFel(null);
    try {
      const res = await fetch("/api/stripe/kop-krediter", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paket: paketId, recipientId: forfragan }),
      });
      const svar = await res.json().catch(() => ({}));
      if (!res.ok || !svar.url) throw new Error(svar.error || "Kunde inte öppna betalningen.");
      window.location.assign(svar.url);
    } catch (err) {
      setFel(err.message);
      setValt(null);
    }
  }

  return (
    <>
      <div className="kredit-topp">
        <div className={`kredit-saldo${lagt ? " lagt-saldo" : ""}`}>
          <span className="etikett">Krediter</span>
          <span className="tal">{saldo ?? "–"}</span>
          <span>{saldo === null ? "Saldot kunde inte läsas just nu." : saldo === 1 ? "kredit kvar" : "krediter kvar"}</span>
          {nastaUtgang && (
            <p className="utgang">
              {krediterText(nastaUtgang.kvar)} går ut {datum(nastaUtgang.giltig_till)}
            </p>
          )}
        </div>

        <div>
          <p style={{ margin: "0 0 12px", fontSize: 14, lineHeight: 1.5 }}>
            En kredit låser upp en förfrågan: ni ser kundens kontaktuppgifter och kan svara. Det är alltid gratis att
            läsa förfrågan och att tacka nej. Köpta krediter gäller i 12 månader, och de som går ut först används först.
          </p>
          {kanKopa ? (
            <div className="kredit-paket">
              {KREDITPAKET.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className={`kredit-paketkort${p.vanligast ? " vanligast" : ""}`}
                  disabled={valt !== null}
                  onClick={() => kop(p.id)}
                >
                  {p.vanligast && <span className="marke">Vanligast</span>}
                  <span className="antal">{krediterText(p.antal)}</span>
                  <span className="pris">{valt === p.id ? "Öppnar betalningen..." : kronor(p.prisOre)}</span>
                  <span className="per">{kronor(Math.round(p.prisOre / p.antal))} per kredit · exkl. moms</span>
                </button>
              ))}
            </div>
          ) : (
            <p className="login-notis" style={{ margin: 0 }}>
              Det är bolagets huvudadmin, den som tog över profilen, som köper krediter. Ni kan låsa upp förfrågningar
              med de krediter som finns.
            </p>
          )}
          {forfragan && kanKopa && (
            <p className="note" style={{ fontSize: 12.5 }}>Efter betalningen kommer ni tillbaka till förfrågan.</p>
          )}
          {fel && <p style={{ color: "var(--color-error)", fontSize: 13, margin: "10px 0 0" }}>{fel}</p>}
        </div>
      </div>

      <section className="kredit-historik">
        <h3 style={{ margin: "0 0 12px", fontSize: 16 }}>Historik</h3>
        {historikSaknas ? (
          <p style={{ color: "var(--color-muted)", fontSize: 14 }}>Historiken kunde inte läsas just nu.</p>
        ) : historik.length === 0 ? (
          <p style={{ color: "var(--color-muted)", fontSize: 14 }}>Inga händelser än.</p>
        ) : (
          <div className="tabellrullning">
            <table className="admin-tabell">
              <thead>
                <tr>
                  <th>Datum</th>
                  <th>Händelse</th>
                  <th className="num">Krediter</th>
                  <th className="num">Saldo</th>
                  <th>Kvitto</th>
                </tr>
              </thead>
              <tbody>
                {historik.map((h) => (
                  <tr key={h.id}>
                    <td>{datum(h.datum)}</td>
                    <td>
                      {h.beskrivning}
                      {h.giltigTill && (
                        <span style={{ color: "var(--color-muted)", fontSize: 12 }}> · gäller till {datum(h.giltigTill)}</span>
                      )}
                    </td>
                    <td className={`num${h.antal > 0 ? " plus" : ""}`}>{h.antal > 0 ? `+${h.antal}` : `−${-h.antal}`}</td>
                    <td className="num">{h.saldoEfter}</td>
                    <td>
                      {h.kvittoUrl && (
                        <a href={h.kvittoUrl} target="_blank" rel="noopener noreferrer">
                          Kvitto
                        </a>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
