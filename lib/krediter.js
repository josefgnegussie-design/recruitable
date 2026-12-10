// Krediterna: bolagen betalar per förfrågan de låser upp, med förbetalda
// krediter. Ersätter Premium-prenumerationen. Tabellerna och reglerna i
// databasen finns i supabase/migration_krediter.sql.
//
// Delas av servern och dashboarden. Inget här är hemligt — priserna visas för
// bolagen — men det som faktiskt debiteras avgörs på servern, i
// /api/stripe/kop-krediter, utifrån paketets id och aldrig utifrån ett pris
// som klienten skickar.

// Priser i öre exklusive moms. Momsen läggs på i Stripe Checkout.
export const KREDITPAKET = [
  { id: "3", antal: 3, prisOre: 34900 },
  { id: "5", antal: 5, prisOre: 49900, vanligast: true },
  { id: "10", antal: 10, prisOre: 74900 },
];

export function hittaPaket(id) {
  return KREDITPAKET.find((p) => p.id === id) ?? null;
}

// Köpta krediter gäller ett år från köpet.
export const GILTIGHET_KOP_DAGAR = 365;

// Gratis krediter när bolaget tagit över sin profil, så att den första
// affärsmöjligheten inte kostar något.
export const STARTKREDITER = 2;
export const GILTIGHET_START_DAGAR = 90;

// Under den här nivån markeras saldot som lågt i dashboarden.
export const LAGT_SALDO = 3;

// Vad det kostar att låsa upp en förfrågan. En kredit för alla förfrågningar,
// också inbjudningar från Upphandling. Ska priset senare bero på storleken
// (antal_personer) är det här det ändras.
export function kreditkostnad(/* inquiry */) {
  return 1;
}

export function kronor(ore) {
  return (ore / 100).toLocaleString("sv-SE", { minimumFractionDigits: 0, maximumFractionDigits: 2 }) + " kr";
}

export function krediterText(n) {
  return `${n} ${n === 1 ? "kredit" : "krediter"}`;
}

// Delar ut startkrediterna om bolaget inte redan fått dem. Säker att anropa
// vid varje sidvisning: databasen ser till att det bara sker en gång. Ett fel
// här får aldrig hindra sidan från att visas.
export async function sakerstallStartkrediter(admin, companyId) {
  const { error } = await admin.rpc("kredit_sakerstall_start", {
    p_company: companyId,
    p_antal: STARTKREDITER,
    p_dagar: GILTIGHET_START_DAGAR,
  });
  if (error) console.error(`Kunde inte ge startkrediter till bolag ${companyId}:`, JSON.stringify(error));
}

// Bolagets saldo, eller null om det inte gick att läsa (t.ex. för att
// migrationen inte körts). Null visas som att saldot är okänt, inte som noll.
export async function hamtaSaldo(admin, companyId) {
  const { data, error } = await admin.rpc("kredit_saldo", { p_company: companyId });
  if (error) {
    console.error(`Kunde inte läsa kreditsaldo för bolag ${companyId}:`, JSON.stringify(error));
    return null;
  }
  return data ?? 0;
}
