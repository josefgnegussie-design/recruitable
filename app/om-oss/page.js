import Link from "next/link";

const FAQ = [
  {
    q: "Varifrån kommer uppgifterna om bolagen?",
    a: "Från offentlig bolagsdata (Bolagsverket, via bland annat Allabolag, Ratsit och Bolagsfakta) samt respektive bolags egna webbplatser. Orter och koordinater bygger på GeoNames postnummerregister (CC BY 4.0). Har ett bolag inte själv fyllt i sin profil härleder vi yrkesområde och tjänst ur bolagsnamnet och verksamhetsbeskrivningen hos Bolagsverket, och profilen säger då det. Varje bolagsprofil visar när informationen senast kontrollerades.",
  },
  {
    id: "rangordning",
    q: "Rangordnar eller rekommenderar ni bolag?",
    a: "Vi rekommenderar inga enskilda bolag, och ingen kan betala för en bättre placering. Träfflistan sorteras efter hur väl bolagen passar det ni sökt på: bolag med säte på orten först, sedan de som själva angett yrkesområdet. Gäller sökningen en roll som hör till två yrkesområden, till exempel truckförare inom både lager och industri, visas bolag inom det första området före bolag som bara har det andra. Vid lika träff visas först bolag som kan svara er direkt via Recruitable, sedan bolag med auktorisation eller kollektivavtal och bolag med komplett profil. Övrig ordning blandas varje dag, så att inget bolag gynnas av sitt namn. Det är alltid ni som väljer vilka bolag som får förfrågan.",
  },
  {
    q: "Vilka bolag ingår i registret?",
    a: "Bemannings- och rekryteringsföretag verksamma i Sverige, inom allt fler branscher och yrkesområden i takt med att registret växer.",
  },
  {
    q: "Hur ofta uppdateras informationen?",
    a: "Vi kontrollerar och kompletterar uppgifterna löpande. Datumet för senaste kontroll anges längst ner på varje sida.",
  },
  {
    q: "Kan vårt bolag bli listat i registret?",
    a: (
      <>
        Om ni är ett bemannings- eller rekryteringsföretag som vill bli en del av registret går det bra att{" "}
        <Link href="/for-bolag/registrera">skapa konto</Link>.
      </>
    ),
  },
];

// Om oss berättar varför tjänsten finns. Stegen för hur den används står på
// startsidan och upprepas inte här, och visionen är ett citat i stället för en
// mörk ruta med centrerad fetstil. Ingressen står i mitten, visionen står under
// rubriken i vänsterspalten (sist på mobil) och frågorna står till vänster om
// svaren, så att ingen spalt lämnas tom.
export default function OmOssPage() {
  return (
    <div id="view-om-oss">
      <section className="about-hero about-hero-mitt">
        <div className="l-kicker">Om Recruitable</div>
        <h1>Rätt rekryteringspartner hittar man inte av en slump</h1>
        <p className="about-hero-sub">
          Med Recruitable gör ni researchen innan första mötet. Ni ser vilka bolag som finns, vad de erbjuder
          och på vilka villkor, och tar kontakt med dem som faktiskt passar.
        </p>
      </section>

      <section className="l-section l-split om-varfor">
        <h2>Varför Recruitable finns</h2>
        <div className="l-prosa">
          <p>
            Att välja bemannings- eller rekryteringspartner påverkar både kostnad och kvalitet under lång tid.
            Ändå görs valet ofta på för lite information.
          </p>
          <p>
            De flesta arbetsgivare väljer utifrån hur ett första möte känns, inte utifrån vad marknaden har att
            erbjuda. Då är det svårt att veta om man hittat rätt bolag eller bara det första man pratade med.
          </p>
          <p>
            Recruitable samlar uppgifter om de bemannings- och rekryteringsföretag som är verksamma i Sverige:
            omsättning, storlek, kollektivavtal, auktorisation och vilka områden de arbetar inom. Ni kan jämföra
            innan ni tar kontakt, och lägger mindre tid på möten som inte leder någonstans.
          </p>
        </div>
        <blockquote className="l-citat">
          Vår vision är att jämna ut oddsen i rekryteringsbranschen, så att bolagen konkurrerar om att ge
          kunderna mest möjliga värde.
        </blockquote>
      </section>

      <section className="l-section om-faq">
        <h2>Frågor och svar</h2>
        <div className="faq-list">
          {FAQ.map((item) => (
            <div className="faq-item" key={item.q} id={item.id}>
              <p className="faq-q">{item.q}</p>
              <p className="faq-a">{item.a}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="l-section l-section-sist">
        <div className="l-strip">
          <div>
            <h3>Se vad marknaden erbjuder</h3>
            <p>Filtrera fram de bolag som matchar era villkor och skicka en förfrågan direkt.</p>
          </div>
          <Link className="btn-lg primary" href="/rekrytera">Utforska registret</Link>
        </div>
      </section>
    </div>
  );
}
