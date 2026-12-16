import { NextResponse } from "next/server";
import { rateLimit } from "@/lib/rateLimit";
import { tolka, MAX_TECKEN } from "@/lib/aiSok";
import { hamtaBolag } from "@/lib/companiesRepo";
import { tolkaEnkelt } from "@/lib/enkelTolkning";
import { sparaSokning } from "@/lib/aiSokLogg";
import { NARRADIER } from "@/lib/narOmrade";
import { fragaFor, provaBesvarade, provaTolkning, vadSaknas } from "@/lib/foljdfraga";

export const runtime = "nodejs";

const TOMT = { omrade: "", tjanst: "", ort: "" };
const TOMMA_DETALJER = { antal: null, start: "" };

// AI-sökfältet på startsidan och Rekrytera. Varje anrop kostar ett modellanrop, så taket är
// dubbelt: få anrop per minut stoppar skript, ett dagstak per IP begränsar
// kostnaden om någon försöker ändå. Går tolkningen inte att göra (ingen nyckel,
// fel hos leverantören) tolkas texten enkelt i stället, med ort och yrkesområde
// ur ordlistorna. Svaret är antingen filtret att söka med eller en följdfråga
// ({ fraga, tolkning }) när yrkesområde eller ort saknas.
export async function POST(request) {
  const perMinut = await rateLimit(request, "ai-sok-minut", 6, 60);
  if (perMinut) return perMinut;
  const perDag = await rateLimit(request, "ai-sok-dag", 60, 86400);
  if (perDag) return perDag;

  let body = {};
  try {
    body = (await request.json()) ?? {};
  } catch {
    return NextResponse.json({ error: "Ogiltig förfrågan." }, { status: 400 });
  }
  let { text = "" } = body;
  if (typeof text !== "string" || !text.trim()) {
    return NextResponse.json({ error: "Beskriv kortfattat vad ni söker." }, { status: 400 });
  }
  text = text.trim().slice(0, MAX_TECKEN);

  // Ett svar på en följdfråga (lib/foljdfraga.js) skickar med tolkningen från
  // första anropet, kompletterad med svaret. Texten tolkas då inte igen.
  const besvarade = provaBesvarade(body.besvarade);
  let tolkat = null;
  let ai = false;
  if (body.tolkning) {
    tolkat = provaTolkning(body.tolkning);
    ai = Boolean(body.ai);
    // En inskriven ort som inte finns: fråga igen i stället för att söka i
    // hela landet.
    const skrevOrt = typeof body.tolkning.ort === "string" ? body.tolkning.ort.trim().slice(0, 60) : "";
    if (skrevOrt && !tolkat.ort) {
      return NextResponse.json({
        fraga: { ...fragaFor("ort"), fel: `Hittade ingen ort som heter ${skrevOrt}.` },
        tolkning: tolkat,
        tolkad: ai,
        besvarade: besvarade.filter((f) => f !== "ort"),
      });
    }
  } else {
    try {
      tolkat = await tolka(text);
      ai = Boolean(tolkat);
    } catch (err) {
      console.error("AI-sök: tolkningen misslyckades:", err?.status ?? "", err?.message);
    }
    // Utan AI-svar tolkas texten enkelt i stället (lib/enkelTolkning.js), så
    // att besökaren inte hamnar på hela registret. tolkad: false gör att
    // förfrågan inte markerar fälten som ifyllda av AI.
    if (!tolkat) tolkat = { ...tolkaEnkelt(text), omradeAlt: "", ...TOMMA_DETALJER };
  }

  // Saknas yrkesområde eller ort frågar fältet hellre än gissar. Varje fråga
  // ställs en gång; den som hoppar över får sökningen utan det filtret.
  const saknas = vadSaknas(text, tolkat);
  if (saknas && !besvarade.includes(saknas)) {
    return NextResponse.json({ fraga: fragaFor(saknas), tolkning: tolkat, tolkad: ai, besvarade });
  }

  // Antal och start påverkar inte vilka bolag som visas, bara förfrågan.
  const { antal, start, omradeAlt, ...forsta } = tolkat;
  const { filter, totalt } = await vidgaTillTraffar(forsta, omradeAlt);
  // omrade2 finns bara i filtret när rollen hör till två yrkesområden.
  const sokId = await sparaSokning({
    text,
    ai,
    filter,
    detaljer: { antal, start },
    tolkat: besvarade.length ? { ...tolkat, foljdfragor: besvarade } : tolkat,
    traffar: totalt,
  });
  return NextResponse.json({ ...filter, antal, start, tolkad: ai, sokId });
}

// En roll på gränsen mellan två yrkesområden söks i båda från början
// (truckförare: lager och industri). Tidigare provades det andra området bara
// när det första gav för få träffar, så en sökning på truckförare i Göteborg
// missade industribemanare som WRKFRC: lagerbolagen räckte till tre träffar.
//
// Tre filter tillsammans kan bli så smalt att nästan inget bolag matchar, och
// en tom eller nästan tom resultatsida är ett sämre svar än en lite bredare.
// Släpp därför filtren ett i taget, det minst avgörande först, tills minst
// MIN_TRAFFAR bolag matchar: först tjänsten, sedan vidgas orten till
// närområdet, 25, 50 och 100 km (Partille: Göteborg, Mölndal, Lerum), sedan
// släpps orten och sist, om området är för tunt även i hela landet, området.
// Når inget steg dit används det smalaste steget som gav någon träff alls, och
// ger inget steg en enda träff blir sökningen helt bred.
const MIN_TRAFFAR = 3;

async function vidgaTillTraffar(forsta, omradeAlt = "") {
  const filter = forsta.omrade && omradeAlt ? { ...forsta, omrade2: omradeAlt } : forsta;
  const steg = [
    filter,
    { ...filter, tjanst: "" },
    // Hellre grannkommunerna än hela landet: utan det gav en sökning i
    // Partille bolag i Stockholm överst.
    ...(filter.ort ? NARRADIER.map((radie) => ({ ...filter, tjanst: "", radie })) : []),
    { ...filter, tjanst: "", ort: "" },
    // Har knappt något bolag i registret området alls (El: två bolag i hela
    // landet) är orten mer värd än området: visa bolagen på orten.
    { ...filter, tjanst: "", omrade: "", omrade2: "" },
  ];
  let forstaMedTraff = null;
  let forstaTotalt = null;
  const provade = new Set();
  for (const f of steg) {
    if (!f.omrade && !f.tjanst && !f.ort) break;
    const nyckel = `${f.omrade}|${f.omrade2 || ""}|${f.tjanst}|${f.ort}|${f.radie || 0}`;
    if (provade.has(nyckel)) continue;
    provade.add(nyckel);
    try {
      const { totalt } = await hamtaBolag({ ...f, antal: 1 });
      if (totalt >= MIN_TRAFFAR) return { filter: f, totalt };
      if (totalt > 0 && !forstaMedTraff) {
        forstaMedTraff = f;
        forstaTotalt = totalt;
      }
    } catch (err) {
      console.error("AI-sök: kunde inte räkna träffar:", err?.message);
      return { filter: f, totalt: null };
    }
  }
  return forstaMedTraff ? { filter: forstaMedTraff, totalt: forstaTotalt } : { filter: TOMT, totalt: null };
}
