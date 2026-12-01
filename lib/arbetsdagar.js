// Arbetsdagar mellan två tidpunkter, för löftet "en till två arbetsdagar" i
// granskningen. Lördag och söndag räknas inte. Helgdagar räknas som vanliga
// dagar: en påminnelse en dag för tidigt kring jul är bättre än en lista att
// underhålla, och granskaren ser själv vilket datum ansökan kom in.
//
// Räknas i svensk tid, så att en ansökan som kom in en fredag kväll inte
// räknas som en lördagsansökan bara för att servern går på UTC.

function svenskDag(datum) {
  // "2026-12-01" för datumet i Stockholm.
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Stockholm" }).format(datum);
}

// Hela arbetsdagar som passerat efter inskickningsdagen, till och med
// dagen före idag. En ansökan från i måndags har väntat två arbetsdagar på
// torsdagen (tisdag och onsdag).
export function arbetsdagarSedan(fran, nu = new Date()) {
  const start = new Date(`${svenskDag(new Date(fran))}T12:00:00Z`);
  const idag = new Date(`${svenskDag(nu)}T12:00:00Z`);
  let dagar = 0;
  for (let d = new Date(start.getTime() + 864e5); d < idag; d = new Date(d.getTime() + 864e5)) {
    const veckodag = d.getUTCDay();
    if (veckodag !== 0 && veckodag !== 6) dagar++;
  }
  return dagar;
}

// Registreringen lovar besked inom en till två arbetsdagar. En ansökan från
// måndag ska alltså ha besked senast onsdag, och på torsdagsmorgonen — när två
// hela arbetsdagar passerat — är löftet brutet.
export const GRANSKNING_LOFTE_ARBETSDAGAR = 2;

export function granskningForsenad(fran, nu = new Date()) {
  return arbetsdagarSedan(fran, nu) >= GRANSKNING_LOFTE_ARBETSDAGAR;
}
