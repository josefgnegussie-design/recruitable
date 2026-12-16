import { giltigStart, tolkaAntal } from "@/lib/forfraganDetaljer";
import InquiryWizard from "@/components/inquiry/InquiryWizard";
import { hamtaBolag, hamtaBolagMedId, hamtaBolagMedSlug } from "@/lib/companiesRepo";
import { publikaBolag } from "@/lib/publikBolag";
import { arId } from "@/lib/slug";
import { arSokId } from "@/lib/sokId";
import { kommunerInom, tolkaRadie } from "@/lib/narOmrade";
import { YRKESOMRADEN } from "@/lib/taxonomy";

export const dynamic = "force-dynamic";

// Träfflistan tas fram på servern. Tidigare importerades hela registret i
// klientkoden och filtrerades i webbläsaren, vilket inte bär vid ett par tusen
// bolag. Taket på 100 finns för att guiden listar varje träff som ett kort med
// kryssruta — fler än så är ingen användbar valsituation, och breda sökningar
// bör snävas in i filtret i stället.
const MAX_TRAFFAR = 100;

// ?bolag= kommer från knappen på en profilsida: besökaren har redan valt sitt
// bolag och ska inte möta en träfflista. Ett upphört eller okänt bolag ger
// vanlig sökning i stället — profilen visar ingen knapp för dem, så hit kommer
// man bara med en gammal eller handskriven länk.
async function forvaltBolag(nyckel) {
  if (typeof nyckel !== "string" || !nyckel) return null;
  const bolag = arId(nyckel) ? await hamtaBolagMedId(nyckel) : await hamtaBolagMedSlug(nyckel);
  return bolag && !bolag.retiredAt ? bolag : null;
}

export default async function PartnersResultPage({ searchParams }) {
  const params = await searchParams;

  const forvalt = await forvaltBolag(params.bolag);
  if (forvalt) {
    return (
      <InquiryWizard
        filters={{ beskrivning: "", omrade: "", service: "", ort: "", antal: null, start: "", ai: false, bolag: forvalt.slug || String(forvalt.id) }}
        results={publikaBolag([forvalt])}
        totalt={1}
      />
    );
  }

  const filters = {
    beskrivning: params.beskrivning || "",
    omrade: params.omrade || "",
    // Andra yrkesområdet för en roll på gränsen (AI-sökfältet, /api/ai-sok).
    // Bara ett känt område, och bara tillsammans med det första.
    omrade2:
      params.omrade && params.omrade2 !== params.omrade && Object.hasOwn(YRKESOMRADEN, params.omrade2 || "")
        ? params.omrade2
        : "",
    service: params.tjanst || "",
    ort: params.ort || "",
    radie: params.ort ? tolkaRadie(params.radie) : 0,
    antal: tolkaAntal(params.antal),
    start: giltigStart(params.start) ? params.start : "",
    ai: params.ai === "1",
    sok: arSokId(params.sok) ? params.sok : "",
  };

  const { bolag, totalt } = await hamtaBolag({
    omrade: filters.omrade,
    omrade2: filters.omrade2,
    tjanst: filters.service,
    ort: filters.ort,
    radie: filters.radie,
    antal: MAX_TRAFFAR,
    rangordna: true,
  });

  // Grannkommunerna sökningen vidgats till, närmast först, för texten ovanför
  // listan. Orten själv står först i listan och hoppas över.
  if (filters.radie) {
    filters.narKommuner = kommunerInom(filters.ort, filters.radie)
      .slice(1)
      .map((k) => k.kommun);
  }

  // Korten hamnar i en klientkomponent, alltså i sidans egen källkod.
  // Nyckeln gör att guiden börjar om när filtret ändras på samma sida, till
  // exempel när en del av AI-tolkningen tas bort, så att förfrågans fält följer
  // med det nya filtret.
  const nyckel = [filters.omrade, filters.omrade2, filters.service, filters.ort, filters.radie].join("|");
  return <InquiryWizard key={nyckel} filters={filters} results={publikaBolag(bolag)} totalt={totalt} />;
}
