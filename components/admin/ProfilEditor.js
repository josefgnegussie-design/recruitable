"use client";

import { useMemo, useState } from "react";
import { YRKESOMRADEN, TJANSTER } from "@/lib/taxonomy";
import MultiSelectField from "@/components/MultiSelectField";
import ImageUploadField from "@/components/admin/ImageUploadField";
import BildspelField from "@/components/admin/BildspelField";
import AdressField from "@/components/admin/AdressField";
import TjanstInfo from "@/components/TjanstInfo";
import { ISO_CERTIFIERINGAR } from "@/lib/iso";

// Bolagets hela profil i ett formulär. Låg tidigare i två: GrundprofilEditor i
// 900 px-panelen och ProfileEditor i en egen 720 px-spalt med egen rubrik och
// egen Spara-knapp under den — två sidor limmade på varandra, med logotypfältet
// dubblerat i båda. Ingenting här är låst bakom premium: fälten är det kunden
// väljer leverantör utifrån, så en tom profil kostar registret mer än den ger.
// Med utkastMapp satt (utkast/<user_id>) redigeras ett utkast medan ansökan
// granskas: det sparas på ansökan och publiceras först vid godkännandet.
export default function ProfilEditor({ company, utkastMapp = null }) {
  const bildmapp = utkastMapp || company.id;
  const [logo, setLogo] = useState(company.logo || "");
  const [vision, setVision] = useState(company.vision || "");
  const [description, setDescription] = useState(company.description || "");
  const [services, setServices] = useState(company.services || []);
  const [focus, setFocus] = useState(company.focus || []);
  const [roles, setRoles] = useState(company.recruiting_roles || []);
  const [link, setLink] = useState(company.link || "");
  const [contact, setContact] = useState(company.contact || "");
  const [ka, setKa] = useState(Boolean(company.ka));
  const [iso, setIso] = useState(company.iso_certifications || []);
  const [slideshow, setSlideshow] = useState(company.slideshow || []);
  const [addresses, setAddresses] = useState(company.addresses || []);

  // Nyckeltalen kom ur Bolagsverket och årsredovisningar och var låsta. De är
  // bolagets egna nu — omsättningen i registret är ofta räkenskapsåret 2024, och
  // den som tar över sin profil ska kunna skriva dit årets siffra och tala om
  // vilket år den gäller.
  const egna = company.company_key_figures || {};
  // Fältet visar bara talet — enheten sitter i etiketten bredvid, och det
  // sparade värdet bär den ("186,2 Mkr"). Utan det här skulle bolaget se sin
  // egen siffra med enheten i rutan och tro att de ska skriva den själva.
  const [revenue, setRevenue] = useState(
    String(egna.revenue || "")
      .replace(/\s*Mkr\.?$/i, "")
      .trim()
  );
  const [revenueYear, setRevenueYear] = useState(egna.revenue_year ?? "");
  const [employees, setEmployees] = useState(egna.employees || "");
  const [employeesYear, setEmployeesYear] = useState(egna.employees_year ?? "");

  const [customerScore, setCustomerScore] = useState(
    company.surveys?.customer_satisfaction?.score ?? ""
  );
  const [customerSource, setCustomerSource] = useState(
    company.surveys?.customer_satisfaction?.source ?? ""
  );
  const [customerYear, setCustomerYear] = useState(
    company.surveys?.customer_satisfaction?.year ?? ""
  );
  const [employeeScore, setEmployeeScore] = useState(
    company.surveys?.employee_satisfaction?.score ?? ""
  );
  const [employeeSource, setEmployeeSource] = useState(
    company.surveys?.employee_satisfaction?.source ?? ""
  );
  const [employeeYear, setEmployeeYear] = useState(
    company.surveys?.employee_satisfaction?.year ?? ""
  );

  const [status, setStatus] = useState("idle");
  const [error, setError] = useState("");

  // Yrkesrollerna som erbjuds följer de valda yrkesområdena. Hela taxonomin är
  // drygt 700 roller — utan den avgränsningen blir listan obrukbar, och en roll
  // vald ur ett område bolaget inte rekryterar inom vore ändå motsägelsefull.
  const roleOptions = useMemo(() => {
    const areas = focus.length ? focus : Object.keys(YRKESOMRADEN);
    return [...new Set(areas.flatMap((a) => YRKESOMRADEN[a] || []))].sort((a, b) =>
      a.localeCompare(b, "sv")
    );
  }, [focus]);

  // Tas ett yrkesområde bort ska dess roller inte ligga kvar osynliga i
  // registret. De rensas här och inte vid sparning, så att den som redigerar ser
  // vad valet innebar.
  function handleFocusChange(next) {
    setFocus(next);
    const kvar = new Set(
      (next.length ? next : Object.keys(YRKESOMRADEN)).flatMap((a) => YRKESOMRADEN[a] || [])
    );
    setRoles((prev) => prev.filter((r) => kvar.has(r)));
  }

  function surveyEntry(score, year, source) {
    if (score === "" || score === null) return null;
    return { score: Number(score), year: Number(year), source: source.trim() };
  }

  const iAr = new Date().getFullYear();

  async function handleSubmit(e) {
    e.preventDefault();

    // Routen avvisar adresser utan postort, men med ett allmänt
    // "ofullständig eller ogiltig förfrågan" som inte säger vilket fält som
    // fattas. Det här beskedet pekar ut raden.
    const utanOrt = addresses.findIndex((a) => !(a.city || "").trim());
    if (utanOrt >= 0) {
      setStatus("error");
      setError(`Adress ${utanOrt + 1} saknar postort. Fyll i den eller ta bort raden.`);
      return;
    }

    // Samma skäl som för postorten: routen avvisar ett betyg utan giltigt år,
    // men utan att säga vilket fält det gäller. Äldre mätningar sparades utan
    // år och fångas här första gången bolaget sparar igen.
    const utanAr = [
      ["Kundnöjdhet", customerScore, customerYear],
      ["Medarbetarnöjdhet", employeeScore, employeeYear],
    ].find(([, betyg, ar]) => betyg !== "" && !(Number.isInteger(Number(ar)) && ar >= 2000 && ar <= iAr));
    if (utanAr) {
      setStatus("error");
      setError(`${utanAr[0]} saknar årtal. Ange vilket år mätningen gjordes (2000–${iAr}).`);
      return;
    }

    setStatus("loading");
    setError("");

    const res = await fetch(utkastMapp ? "/api/profil/utkast" : "/api/profil/grunduppgifter", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        companyId: company.id,
        logo,
        vision,
        description,
        services,
        focus,
        recruitingRoles: roles,
        link,
        contact,
        ka,
        iso,
        slideshow,
        addresses,
        // Tomma fält skickas som null och inte som "", så att en rensad siffra
        // blir tom i registret i stället för en tom sträng som ser ut som ett
        // värde när profilen renderas.
        revenue: revenue.trim() || null,
        revenueYear: revenueYear === "" ? null : Number(revenueYear),
        employees: employees.trim() || null,
        employeesYear: employeesYear === "" ? null : Number(employeesYear),
        surveys: {
          customer_satisfaction: surveyEntry(customerScore, customerYear, customerSource),
          employee_satisfaction: surveyEntry(employeeScore, employeeYear, employeeSource),
        },
      }),
    });

    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      setStatus("error");
      setError(body.error || "Kunde inte spara. Försök igen.");
      return;
    }

    setStatus("sparat");
  }

  return (
    <form onSubmit={handleSubmit} style={{ marginTop: 24 }}>
      <div className="auth-panel">
        <h3 style={{ marginTop: 0 }}>{utkastMapp ? "Börja på er profil" : "Er profil"}</h3>
        {utkastMapp ? (
          <p style={{ fontSize: 13, color: "var(--color-muted)", marginBottom: 0 }}>
            Medan vi granskar ansökan kan ni fylla i profilen. Den sparas som ett utkast och syns inte för
            någon förrän ansökan är godkänd. Då publiceras den direkt, så att ni är synliga från första dagen.
          </p>
        ) : (
        <p style={{ fontSize: 13, color: "var(--color-muted)", marginBottom: 0 }}>
          Det här är uppgifterna ni själva svarar för, och allt här syns för den som söker
          leverantör. Även nyckeltalen: de kom från Bolagsverket och årsredovisningar, men är era
          att uppdatera nu. Profilen visar vad ni ändrat och när — det är så en siffra ni skrivit
          själva ändå går att jämföra med en hämtad ur en årsredovisning. Organisationsnummer och
          bolagsnamn ändrar vi åt er; hör av er så gör vi det.
        </p>
        )}
      </div>

      <div className="auth-panel" style={{ marginTop: 20 }}>
        <div className="filter-title">Logotyp</div>
        <ImageUploadField
          label="Logotyp"
          value={logo}
          onChange={setLogo}
          companyId={bildmapp}
          folder="logo"
          shape="square"
        />
      </div>

      <div className="auth-panel" style={{ marginTop: 20 }}>
        <div className="filter-title">Presentation</div>
        <div className="field">
          <label htmlFor="gp-vision">Vision</label>
          <textarea
            id="gp-vision"
            value={vision}
            onChange={(e) => setVision(e.target.value.slice(0, 500))}
            maxLength={500}
            rows={2}
            placeholder="Vad vill ni åstadkomma? Visas som citat på er profil."
          />
          <div className="char-counter">{vision.length}/500 tecken</div>
        </div>
        <div className="field">
          <label htmlFor="gp-description">Om bolaget</label>
          <textarea
            id="gp-description"
            value={description}
            onChange={(e) => setDescription(e.target.value.slice(0, 2000))}
            maxLength={2000}
            rows={5}
            placeholder="Vad gör ni, för vilka, och vad skiljer er från andra?"
          />
          <div className="char-counter">{description.length}/2000 tecken</div>
        </div>
      </div>

      <div className="auth-panel" style={{ marginTop: 20 }}>
        <div className="filter-title">Inriktning</div>
        <div className="field">
          <label htmlFor="gp-services" className="med-info">
            Tjänster
            <TjanstInfo malgrupp="bolag" />
          </label>
          <MultiSelectField
            id="gp-services"
            options={TJANSTER}
            selected={services}
            onChange={setServices}
            placeholder="Välj tjänster..."
          />
        </div>
        <div className="field">
          <label htmlFor="gp-focus">Yrkesområden ni rekryterar inom</label>
          <MultiSelectField
            id="gp-focus"
            options={Object.keys(YRKESOMRADEN)}
            selected={focus}
            onChange={handleFocusChange}
            placeholder="Välj yrkesområden..."
          />
        </div>
        <div className="field">
          <label htmlFor="gp-roles">Yrkesroller</label>
          <MultiSelectField
            id="gp-roles"
            options={roleOptions}
            selected={roles}
            onChange={setRoles}
            placeholder="Välj yrkesroller..."
          />
          <p className="hint">
            {focus.length
              ? "Rollerna följer de yrkesområden ni valt ovan. Den som söker en särskild roll ser vilka bolag som faktiskt rekryterar den."
              : "Välj yrkesområden ovan först — då kortas listan ner till rollerna inom dem."}
          </p>
        </div>
      </div>

      <div className="auth-panel" style={{ marginTop: 20 }}>
        <div className="filter-title">Kontakt</div>
        <div className="field-row">
          <div className="field">
            <label htmlFor="gp-link">Webbplats</label>
            <input
              id="gp-link"
              type="text"
              value={link}
              onChange={(e) => setLink(e.target.value)}
              placeholder="https://www.erabolag.se"
            />
          </div>
          <div className="field">
            <label htmlFor="gp-contact">Kontaktmejl</label>
            <input
              id="gp-contact"
              type="email"
              value={contact}
              onChange={(e) => setContact(e.target.value)}
              placeholder="info@erabolag.se"
            />
            <p className="hint">Hit går förfrågningar som inte matchar något av era betalda kontor.</p>
          </div>
        </div>
      </div>

      <div className="auth-panel" style={{ marginTop: 20 }}>
        <div className="filter-title">Adresser</div>
        <p style={{ fontSize: 13, color: "var(--color-muted)", marginTop: 0 }}>
          Var ni finns. Postorterna visas i sökresultatet, så den som letar leverantör på sin egen
          ort hittar er. Kostar ingenting och är inte begränsat till era betalda kontor.
        </p>
        <AdressField value={addresses} onChange={setAddresses} />
      </div>

      <div className="auth-panel" style={{ marginTop: 20 }}>
        <div className="filter-title">Nyckeltal</div>
        <p className="hint" style={{ marginTop: 0 }}>
          Siffrorna nedan kommer från Bolagsverket och årsredovisningar och är ofta ett par år gamla.
          Skriv era egna så visas de överst på profilen — registrets tal står kvar under, mindre, som
          jämförelse. Ange vilket år er siffra gäller; det är året som gör den jämförbar. Lämnar ni
          ett fält tomt visas bara registrets tal.
        </p>
        <div className="profil-rad">
          <div className="field">
            <label htmlFor="gp-revenue">Omsättning</label>
            {/* Enheten är vår, inte bolagets. Registret är byggt för att jämföra
                bolag, och en kolumn där det står "18,4 Mkr" på en rad och
                "18 400 000" på nästa går inte att läsa som en jämförelse — den
                ser bara ut som en. */}
            <div className="falt-med-enhet">
              <input
                id="gp-revenue"
                type="text"
                inputMode="decimal"
                maxLength={20}
                value={revenue}
                placeholder="t.ex. 18,4"
                onChange={(e) => setRevenue(e.target.value)}
                aria-describedby="gp-revenue-hjalp"
              />
              <span className="enhet">Mkr</span>
            </div>
            <p className="hint" id="gp-revenue-hjalp">
              {company.revenue
                ? `Registret: ${company.revenue}${company.revenue_year ? ` (${company.revenue_year})` : ""}. `
                : "Registret saknar omsättning för er. "}
              Ange talet i miljoner kronor — 0,3 om ni omsatt 300 tkr.
            </p>
          </div>
          <div className="field">
            <label htmlFor="gp-revenue-year">Räkenskapsår</label>
            <input
              id="gp-revenue-year"
              type="number"
              min="1800"
              max={new Date().getFullYear() + 1}
              value={revenueYear}
              placeholder="t.ex. 2025"
              onChange={(e) => setRevenueYear(e.target.value)}
            />
          </div>
        </div>
        <div className="profil-rad">
          <div className="field">
            <label htmlFor="gp-employees">Medarbetare</label>
            <input
              id="gp-employees"
              type="text"
              inputMode="numeric"
              maxLength={10}
              value={employees}
              placeholder="t.ex. 250"
              onChange={(e) => setEmployees(e.target.value)}
            />
            <p className="hint">
              {company.employees
                ? `Registret: ${company.employees}${company.employees_year ? ` (${company.employees_year})` : ""}. `
                : "Registret saknar antal medarbetare för er. "}
              Ange ett helt antal personer.
            </p>
          </div>
          <div className="field">
            <label htmlFor="gp-employees-year">Räkenskapsår</label>
            <input
              id="gp-employees-year"
              type="number"
              min="1800"
              max={new Date().getFullYear() + 1}
              value={employeesYear}
              placeholder="t.ex. 2025"
              onChange={(e) => setEmployeesYear(e.target.value)}
            />
          </div>
        </div>
        {/* Grundat går inte att ändra: det är en registreringsuppgift och inte
            ett tal som åldras mellan boksluten. Har verksamheten äldre rötter än
            den juridiska personen hör det hemma i beskrivningen, där det ryms
            ett sammanhang. */}
        {company.founded && (
          <p className="hint" style={{ marginBottom: 0 }}>
            Grundat {company.founded} enligt Bolagsverket. Det året ändras inte här — har
            verksamheten äldre rötter än bolaget, berätta det under Om bolaget.
          </p>
        )}
      </div>

      <div className="auth-panel" style={{ marginTop: 20 }}>
        <div className="filter-title">Kollektivavtal</div>
        <div className="field">
          <label className="checkbox-row" htmlFor="gp-ka">
            <input id="gp-ka" type="checkbox" checked={ka} onChange={(e) => setKa(e.target.checked)} />
            Vi har kollektivavtal
          </label>
          <p className="hint">
            Visas som en faktauppgift på er profil. Kunder väljer leverantör bland annat utifrån
            det, så kryssa bara i om det stämmer.
          </p>
        </div>
      </div>

      <div className="auth-panel" style={{ marginTop: 20 }}>
        <div className="filter-title">ISO-certifieringar</div>
        <div className="field">
          {ISO_CERTIFIERINGAR.map((c) => {
            const id = `gp-iso-${c.kod.replace(/\D/g, "")}`;
            return (
              <label className="checkbox-row" htmlFor={id} key={c.kod}>
                <input
                  id={id}
                  type="checkbox"
                  checked={iso.includes(c.kod)}
                  onChange={(e) =>
                    setIso((nu) =>
                      e.target.checked ? [...nu, c.kod] : nu.filter((k) => k !== c.kod)
                    )
                  }
                />
                {c.kod} – {c.namn}
              </label>
            );
          })}
          <p className="hint">
            Visas på er profil bara om ni har minst en av dem. Kryssa bara i certifieringar ni
            innehar i dag.
          </p>
        </div>
      </div>

      <div className="profil-rad">
      <div className="auth-panel">
        <div className="filter-title">Undersökningar</div>
        <p style={{ fontSize: 13, color: "var(--color-muted)", marginTop: 0 }}>
          Egna mätningar visas med årtal och källa bredvid siffran, så att den som läser kan
          bedöma vad betyget är värt. Lämna tomt om ni inte mäter.
        </p>
        <div className="survey-row">
          <div>
            <label htmlFor="gp-customer-score">Kundnöjdhet (1–5)</label>
            <input
              id="gp-customer-score"
              type="number"
              min="1"
              max="5"
              step="0.1"
              value={customerScore}
              onChange={(e) => setCustomerScore(e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="gp-customer-year">År</label>
            <input
              id="gp-customer-year"
              type="number"
              min="2000"
              max={iAr}
              step="1"
              placeholder={String(iAr)}
              required={customerScore !== ""}
              value={customerYear}
              onChange={(e) => setCustomerYear(e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="gp-customer-source">Källa</label>
            <input
              id="gp-customer-source"
              type="text"
              placeholder="T.ex. egen kundundersökning"
              value={customerSource}
              onChange={(e) => setCustomerSource(e.target.value)}
            />
          </div>
        </div>
        <div className="survey-row">
          <div>
            <label htmlFor="gp-employee-score">Medarbetarnöjdhet (1–5)</label>
            <input
              id="gp-employee-score"
              type="number"
              min="1"
              max="5"
              step="0.1"
              value={employeeScore}
              onChange={(e) => setEmployeeScore(e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="gp-employee-year">År</label>
            <input
              id="gp-employee-year"
              type="number"
              min="2000"
              max={iAr}
              step="1"
              placeholder={String(iAr)}
              required={employeeScore !== ""}
              value={employeeYear}
              onChange={(e) => setEmployeeYear(e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="gp-employee-source">Källa</label>
            <input
              id="gp-employee-source"
              type="text"
              placeholder="T.ex. medarbetarundersökning"
              value={employeeSource}
              onChange={(e) => setEmployeeSource(e.target.value)}
            />
          </div>
        </div>
      </div>

      <div className="auth-panel">
        <div className="filter-title">Bildspel</div>
        <p style={{ fontSize: 13, color: "var(--color-muted)", marginTop: 0 }}>
          Bilder från verksamheten. De säger ofta mer om hur det är att arbeta med er än en text
          gör.
        </p>
        <BildspelField companyId={bildmapp} value={slideshow} onChange={setSlideshow} />
      </div>
      </div>

      {status === "error" && (
        <p style={{ color: "var(--color-error)", fontSize: 13, marginTop: 16 }}>{error}</p>
      )}
      {status === "sparat" && (
        <p style={{ color: "var(--color-success)", fontSize: 13, marginTop: 16 }}>
          {utkastMapp
            ? "Sparat som utkast. Profilen publiceras så snart ansökan är godkänd."
            : "Sparat. Ändringarna syns på er profil inom några minuter."}
        </p>
      )}

      <button className="qs-btn" type="submit" disabled={status === "loading"} style={{ marginTop: 20 }}>
        {status === "loading" ? "Sparar..." : utkastMapp ? "Spara utkast" : "Spara"}
      </button>
    </form>
  );
}
