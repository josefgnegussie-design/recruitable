import { Resend } from "resend";
import { notisEmails } from "@/lib/platformAdmin";
import { SKAL } from "@/lib/sammanslagning";
import { detaljEtiketter } from "@/lib/forfraganDetaljer";

// Avsändare per flöde — mottagaren ska kunna se på adressen vad mejlet
// gäller, istället för att kvitton, kontobesked och interna notiser alla
// kommer från samma brevlåda.
const AVSANDARE = {
  // Hela förfrågningskedjan: kvitto till kunden, utskick till bolagen.
  forfragan: "Recruitable <forfragan@recruitable.se>",
  // Konto och support: kontaktautosvar, lösenordsbyte, godkänt konto.
  info: "Recruitable <info@recruitable.se>",
  // Interna notiser till oss själva.
  admin: "Recruitable <admin@recruitable.se>",
  // Massutskick till registret — informationsmejlet till bolagen som ännu inte
  // tagit över sin profil — går från en EGEN subdomän, inte från recruitable.se.
  //
  // Ett kallt utskick till tusentals adresser ger studsar och spamanmälningar,
  // och det ryktet fastnar på avsändardomänen. Ligger utskicket på samma domän
  // som förfrågningsmejlen drar det med sig just de mejl bolagen betalar för
  // att få fram. Subdomänen verifieras separat i Resend med egna DKIM- och
  // SPF-poster, så de två strömmarna bedöms var för sig.
  //
  // Null tills subdomänen är verifierad och UTSKICK_AVSANDARE satt i Vercel.
  // Ett massutskick utan egen avsändare ska inte gå — se kravUtskicksavsandare.
  utskick: process.env.UTSKICK_AVSANDARE || null,
};

// Avsändaren för massutskick, eller ett tydligt fel. Anropas av utskicksjobbet
// när det byggs: ett kallt utskick som tyst faller tillbaka på recruitable.se
// vore precis det misstag subdomänen finns för att förhindra.
export function kravUtskicksavsandare() {
  if (!AVSANDARE.utskick) {
    throw new Error(
      "UTSKICK_AVSANDARE saknas. Verifiera utskicksdomänen i Resend och sätt variabeln innan massutskick."
    );
  }
  return AVSANDARE.utskick;
}

// Svar från en mottagare ska alltid landa i den bemannade brevlådan, även
// när mejlet skickats från forfragan@ eller admin@.
const SVARA_TILL = "info@recruitable.se";

const SITE = "https://recruitable.se";

export { send as skickaMejl, renderEmail as mejlmall, escapeHtml, AVSANDARE, SVARA_TILL, SITE };

function getClient() {
  return new Resend(process.env.RESEND_API_KEY);
}

function escapeHtml(v) {
  return String(v)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

// ============================================================
// Gemensam mall — alla mejl delar samma Recruitable-branding
// (mörk header, vitt kort, orange call-to-action-knapp) istället
// för att varje mejltyp bygger sin egen HTML från grunden.
// ============================================================
function renderEmail({ eyebrow, title, bodyHtml, ctaLabel, ctaHref, footerHtml }) {
  return `
  <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:560px;margin:0 auto;color:#16211f;">
    <div style="background:#0f2229;padding:22px 28px;border-radius:10px 10px 0 0;">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
        <td style="padding-right:11px;">
          <div style="width:15px;height:15px;background:#d97b3f;border-radius:3px;transform:rotate(45deg);-ms-transform:rotate(45deg);"></div>
        </td>
        <td>
          <span style="color:#f2efe9;font-size:19px;font-weight:600;letter-spacing:0.2px;">Recruitable</span>
        </td>
      </tr></table>
    </div>
    <div style="border:1px solid #ddd9d1;border-top:none;border-radius:0 0 10px 10px;padding:28px;">
      ${eyebrow ? `<p style="font-size:11px;letter-spacing:0.5px;text-transform:uppercase;color:#828b89;margin:0 0 10px;">${escapeHtml(eyebrow)}</p>` : ""}
      ${title ? `<h2 style="margin:0 0 16px;font-size:20px;">${escapeHtml(title)}</h2>` : ""}
      <div style="font-size:15px;line-height:1.6;">${bodyHtml}</div>
      ${
        ctaLabel && ctaHref
          ? `<a href="${escapeHtml(ctaHref)}" style="display:inline-block;background:#d97b3f;color:#fff;text-decoration:none;padding:12px 22px;border-radius:8px;font-weight:600;font-size:14px;margin-top:22px;">${escapeHtml(ctaLabel)}</a>`
          : ""
      }
      ${footerHtml ? `<p style="margin:22px 0 0;font-size:12.5px;color:#828b89;">${footerHtml}</p>` : ""}
    </div>
  </div>`;
}

// Alla utskick går genom den här — enda stället som pratar med Resend,
// enda stället som loggar/sväljer fel så en trasig mejlfunktion aldrig
// får krascha den anropande routen (förfrågan/kontot finns redan sparat
// oavsett om mejlet går fram).
async function send({ from, to, subject, html, text, replyTo }) {
  if (!process.env.RESEND_API_KEY) {
    console.error(`RESEND_API_KEY saknas — hoppar över mejl "${subject}" till ${to}.`);
    return null;
  }
  const resend = getClient();
  try {
    const result = await resend.emails.send({ from, to, replyTo, subject, html, text });
    if (result?.error) {
      console.error(`Resend-fel för "${subject}" till ${to}:`, JSON.stringify(result.error));
    }
    return result;
  } catch (err) {
    console.error(`Kunde inte skicka "${subject}" till ${to}:`, err);
    return null;
  }
}

// ============================================================
// 1. Bekräftelse till KUNDEN när de skickat en förfrågan — fungerar som
// ett kvitto: hela företaget de representerar och hela förfrågan
// redovisas, så de svart på vitt ser vad som skickats och till vilka
// bolag, innan något bolag ens hunnit granska den.
// ============================================================
export async function sendInquiryConfirmationToRequester(inquiry) {
  const tags = [inquiry.searchRole, inquiry.focusArea, inquiry.service, ...detaljEtiketter(inquiry)].filter(Boolean);
  const tagsHtml = tags.length
    ? `<p style="margin:0 0 14px;">${tags
        .map(
          (t) =>
            `<span style="display:inline-block;background:#f4f2ee;border:1px solid #ddd9d1;border-radius:999px;padding:4px 10px;font-size:12px;color:#3d4644;margin:0 6px 6px 0;">${escapeHtml(t)}</span>`
        )
        .join("")}</p>`
    : "";

  const companyNames = inquiry.companyNames || [];
  // Saknas länken (migrationen inte körd) blir mejlet som förut, utan knapp.
  const uppfoljningUrl = inquiry.uppfoljningsLank ? `${SITE}${inquiry.uppfoljningsLank}` : null;
  // Bekräftelseknappen: förfrågan går inte vidare förrän den tryckts. Saknas
  // den (migrationen inte körd) granskas förfrågan manuellt som förut.
  const bekraftaUrl = inquiry.bekraftaLank ? `${SITE}${inquiry.bekraftaLank}` : null;
  const ingress = bekraftaUrl
    ? "Bekräfta att det är ni som skickat förfrågan genom att trycka på knappen nedan. Först då går den vidare till era valda bolag."
    : "Vi har tagit emot er förfrågan och den granskas nu av Recruitable innan den går vidare till era valda bolag.";
  const narGodkand = bekraftaUrl ? "Så snart ni bekräftat" : "Så snart den är godkänd";
  const avslut = bekraftaUrl
    ? "Har ni inte skickat någon förfrågan kan ni bortse från mejlet. Då går ingenting vidare."
    : "Granskningen sker omgående, men hör av er till info@recruitable.se om ni undrar något under tiden.";

  const html = renderEmail({
    eyebrow: bekraftaUrl ? "Ett steg kvar" : "Förfrågan mottagen",
    title: bekraftaUrl ? `Bekräfta er förfrågan, ${inquiry.requesterName.split(" ")[0]}` : `Tack, ${inquiry.requesterName.split(" ")[0]}!`,
    bodyHtml: `
      <p style="margin:0 0 16px;">${ingress}</p>

      <p style="font-size:11px;letter-spacing:0.5px;text-transform:uppercase;color:#828b89;margin:0 0 8px;">Ert bolag</p>
      <p style="margin:0 0 16px;font-size:14px;line-height:1.6;">
        <b>${escapeHtml(inquiry.requesterCompany)}</b> · ${escapeHtml(inquiry.requesterRole)}<br>
        ${escapeHtml(inquiry.requesterCity)}${inquiry.region ? ` · ${escapeHtml(inquiry.region)}` : ""}${inquiry.requesterWebsite ? ` · ${escapeHtml(inquiry.requesterWebsite)}` : ""}<br>
        ${escapeHtml(inquiry.requesterEmail)}${inquiry.requesterPhone ? ` · ${escapeHtml(inquiry.requesterPhone)}` : ""}
      </p>

      <p style="font-size:11px;letter-spacing:0.5px;text-transform:uppercase;color:#828b89;margin:0 0 8px;">Er förfrågan</p>
      ${tagsHtml}
      <p style="white-space:pre-wrap;margin:0 0 16px;">${escapeHtml(inquiry.description)}</p>

      ${
        companyNames.length
          ? `<p style="font-size:11px;letter-spacing:0.5px;text-transform:uppercase;color:#828b89;margin:0 0 8px;">${bekraftaUrl ? "Går till" : "Skickad till"}</p>
      <p style="margin:0 0 16px;font-size:14px;">${companyNames.map(escapeHtml).join(", ")}</p>`
          : ""
      }

      <p style="margin:0 0 16px;">${narGodkand} ser de valda bolagen förfrågan ovan och kan höra av sig direkt till er på ${escapeHtml(inquiry.requesterEmail)}.</p>
      ${uppfoljningUrl ? `<p style="margin:0 0 16px;">${bekraftaUrl ? "Samma knapp tar er sedan till en sida där ni hela tiden ser" : "Via knappen nedan ser ni hela tiden"} vilka bolag som är intresserade, vilka som tackat nej och vilka som inte svarat än. Länken är personlig, så spara mejlet.</p>` : ""}
      <p style="margin:0;">${escapeHtml(avslut).replace("info@recruitable.se", '<a href="mailto:info@recruitable.se" style="color:#0f2229;">info@recruitable.se</a>')}</p>
    `,
    ctaLabel: bekraftaUrl ? "Bekräfta och skicka" : uppfoljningUrl ? "Följ er förfrågan" : undefined,
    ctaHref: bekraftaUrl || uppfoljningUrl || undefined,
    footerHtml: `Detta är en automatisk bekräftelse. Svarar ni på mejlet når ni oss på info@recruitable.se.`,
  });

  const tagsText = tags.length ? `Söker: ${tags.join(" · ")}\n` : "";
  const companiesText = companyNames.length ? `\n${bekraftaUrl ? "Går till" : "Skickad till"}: ${companyNames.join(", ")}\n` : "";

  const text = `${bekraftaUrl ? `Bekräfta er förfrågan, ${inquiry.requesterName.split(" ")[0]}` : `Tack, ${inquiry.requesterName.split(" ")[0]}!`}

${ingress}
${bekraftaUrl ? `\nBekräfta och skicka: ${bekraftaUrl}\n` : ""}
Ert bolag: ${inquiry.requesterCompany} (${inquiry.requesterRole}), ${inquiry.requesterCity}${inquiry.region ? `, ${inquiry.region}` : ""}
${inquiry.requesterWebsite ? `${inquiry.requesterWebsite}\n` : ""}${inquiry.requesterEmail}${inquiry.requesterPhone ? ` · ${inquiry.requesterPhone}` : ""}

Er förfrågan:
${tagsText}"${inquiry.description}"
${companiesText}
${narGodkand} ser de valda bolagen förfrågan ovan och kan höra av sig direkt till er på ${inquiry.requesterEmail}.
${uppfoljningUrl ? `\nFölj er förfrågan — vilka bolag som är intresserade, har tackat nej eller inte svarat än:\n${uppfoljningUrl}\nLänken är personlig, så spara mejlet.\n` : ""}
${avslut}

— Recruitable`;

  return send({
    from: AVSANDARE.forfragan,
    replyTo: SVARA_TILL,
    to: inquiry.requesterEmail,
    subject: bekraftaUrl ? "Bekräfta er förfrågan" : "Vi har tagit emot er förfrågan",
    html,
    text,
  });
}

// ============================================================
// 2. Notis till PLATTFORMSADMIN (dig) om ny förfrågan att granska
// ============================================================
export async function sendModerationAlertToAdmins(inquiry) {
  const admins = notisEmails();
  const orsaker = inquiry.orsaker || [];
  if (!admins.length) {
    console.error("PLATFORM_ADMIN_EMAILS saknas — kan inte skicka granskningsnotis.");
    return null;
  }

  const html = renderEmail({
    eyebrow: "Ny förfrågan att granska",
    title: inquiry.requesterCompany,
    bodyHtml: `
      <p style="margin:0 0 8px;">${escapeHtml(inquiry.requesterName)} · ${escapeHtml(inquiry.requesterRole)} · ${escapeHtml(inquiry.requesterCity)}</p>
      <p style="white-space:pre-wrap;margin:0 0 16px;">"${escapeHtml(inquiry.description)}"</p>
      ${orsaker.length ? `<p style="font-size:11px;letter-spacing:0.5px;text-transform:uppercase;color:#828b89;margin:0 0 8px;">Därför godkändes den inte automatiskt</p>
      <ul style="margin:0 0 16px;padding-left:18px;">${orsaker.map((o) => `<li>${escapeHtml(o)}</li>`).join("")}</ul>` : ""}
    `,
    ctaLabel: "Granska i kön",
    ctaHref: `${SITE}/admin/moderera-forfragningar`,
  });

  const text = `Ny förfrågan att granska: ${inquiry.requesterCompany}

${inquiry.requesterName} (${inquiry.requesterRole}), ${inquiry.requesterCity}
"${inquiry.description}"
${orsaker.length ? `\nDärför godkändes den inte automatiskt:\n${orsaker.map((o) => `- ${o}`).join("\n")}\n` : ""}
Granska: ${SITE}/admin/moderera-forfragningar`;

  return send({
    from: AVSANDARE.admin,
    to: admins,
    subject: `Ny förfrågan att granska — ${inquiry.requesterCompany}`,
    html,
    text,
  });
}

// ============================================================
// 3. Mejl till BOLAGEN när de fått en förfrågan. Skickas ur
// app/api/admin/moderera-forfragan/route.js när förfrågan GODKÄNNS, inte när
// den lämnas in — granskningen vore utan verkan om bolaget redan hade mejlet i
// korgen. Innehåller avsiktligt inga kontaktuppgifter till avsändaren; de visas
// på Mina sidor först när bolaget accepterat.
//
// Länken går direkt till förfrågan (/mina-sidor/forfragningar/<recipientId>).
// Är bolaget utloggat skickar middlewaren via inloggningen med ?next=, så att
// det ändå landar på rätt förfrågan. Saknas id:t — routningen kunde inte
// sparas — blir länken /mina-sidor som förut.
// ============================================================
export async function sendInquiryReceivedToCompany({ to, inquiry, recipientId }) {
  const lank = recipientId ? `${SITE}/mina-sidor/forfragningar/${recipientId}` : `${SITE}/mina-sidor`;
  const tags = [inquiry.searchRole, inquiry.focusArea, inquiry.service, ...detaljEtiketter(inquiry)].filter(Boolean);
  const tagsHtml = tags.length
    ? `<p style="margin:0 0 16px;">${tags
        .map(
          (t) =>
            `<span style="display:inline-block;background:#f4f2ee;border:1px solid #ddd9d1;border-radius:999px;padding:4px 10px;font-size:12px;color:#3d4644;margin:0 6px 6px 0;">${escapeHtml(t)}</span>`
        )
        .join("")}</p>`
    : "";

  // Rubriken var kundens bolagsnamn och underrubriken deras ort. Mejlet går ut
  // INNAN bolaget accepterat, så hela leaden låg i inkorgen gratis — hur låst
  // Mina sidor än var. Nu är rubriken behovet, och vem som frågar står med
  // förnamn och roll.
  const plats = [inquiry.city, inquiry.region].filter(Boolean).join(", ");
  const rubrik = inquiry.searchRole || inquiry.focusArea || "Ny förfrågan";
  const fragar = [inquiry.requesterFirstName, inquiry.requesterRole].filter(Boolean).join(", ");

  const html = renderEmail({
    eyebrow: "Ny förfrågan",
    title: plats ? `${rubrik} — ${plats}` : rubrik,
    bodyHtml: `
      ${fragar ? `<p style="margin:0 0 18px;color:#6b7573;font-size:14px;">Från ${escapeHtml(fragar)}</p>` : ""}
      ${tagsHtml}
      <p style="white-space:pre-wrap;margin:0;">${escapeHtml(inquiry.description)}</p>
    `,
    ctaLabel: "Se förfrågan på Mina sidor",
    ctaHref: lank,
    footerHtml: `Vem förfrågan kommer ifrån visas på Mina sidor så snart ni klickat Acceptera där.`,
  });

  const tagsText = tags.length ? `Söker: ${tags.join(" · ")}\n` : "";
  const text = `Ni har fått en förfrågan via Recruitable.

${plats ? `${rubrik} — ${plats}` : rubrik}
${fragar ? `Från ${fragar}\n` : ""}${tagsText}"${inquiry.description}"

Logga in på Mina sidor för att tacka ja eller nej till förfrågan: ${lank}
Vem förfrågan kommer ifrån visas där så snart ni klickat Acceptera.

— Recruitable`;

  return send({
    from: AVSANDARE.forfragan,
    replyTo: SVARA_TILL,
    to,
    subject: `Ny förfrågan via Recruitable — ${plats ? `${rubrik}, ${plats}` : rubrik}`,
    html,
    text,
  });
}

// ============================================================
// 4b. Notis till PLATTFORMSADMIN när ett bolag accepterat eller tackat nej till en
// förfrågan. Tillsammans med #2 ger detta en mejlspårbar logg av hela
// kedjan (skickad → granskad → bolagets beslut), utöver statusen som
// redan lagras i inquiry_recipients. Se /admin/logg för själva loggboken.
// ============================================================
export async function sendRecipientDecisionToAdmin({ inquiry, companyName, decision }) {
  const admins = notisEmails();
  if (!admins.length) {
    console.error("PLATFORM_ADMIN_EMAILS saknas — kan inte skicka beslutsnotis.");
    return null;
  }

  const decidedLabel = decision === "accepted" ? "Accepterad" : "Tackat nej";
  const decidedVerb = decision === "accepted" ? "accepterat" : "tackat nej till";

  const html = renderEmail({
    eyebrow: decidedLabel,
    title: companyName,
    bodyHtml: `
      <p style="margin:0 0 8px;">${escapeHtml(companyName)} har ${decidedVerb} förfrågan från <b>${escapeHtml(inquiry.requesterCompany)}</b>.</p>
      <p style="white-space:pre-wrap;margin:0;color:#6b7573;font-size:14px;">"${escapeHtml(inquiry.description)}"</p>
    `,
    ctaLabel: "Se hela loggboken",
    ctaHref: `${SITE}/admin/logg`,
  });

  const text = `${companyName} har ${decidedVerb} förfrågan från ${inquiry.requesterCompany}.

"${inquiry.description}"

Loggbok: ${SITE}/admin/logg`;

  return send({
    from: AVSANDARE.admin,
    to: admins,
    subject: `${decidedLabel} — ${companyName} · ${inquiry.requesterCompany}`,
    html,
    text,
  });
}

// ============================================================
// 4. Bekräftelse när ett lösenord byts (Kontoinställningar)
// ============================================================
export async function sendPasswordChangedEmail(email) {
  const html = renderEmail({
    bodyHtml: `
      <p style="margin:0 0 16px;">Ditt lösenord har ändrats.</p>
      <p style="margin:0;color:#828b89;font-size:13px;">Var det inte du som gjorde det? Kontakta oss omgående på <a href="mailto:info@recruitable.se" style="color:#828b89;">info@recruitable.se</a>.</p>
    `,
  });
  const text = `Ditt lösenord har ändrats.

Var det inte du som gjorde det? Kontakta oss omgående på info@recruitable.se.

— Recruitable`;

  return send({
    from: AVSANDARE.info,
    replyTo: SVARA_TILL,
    to: email,
    subject: "Ditt lösenord har bytts",
    html,
    text,
  });
}

// ============================================================
// Bevakning: premiumprofiler som inte syns som de ska
// Skickas av /api/cron/premium-koll, inte av något användarflöde.
// ============================================================
export async function sendPremiumAlertToAdmins({ problems }) {
  const admins = notisEmails();
  if (!admins.length) {
    console.error("PLATFORM_ADMIN_EMAILS saknas — kan inte larma om premiumprofiler.");
    return null;
  }

  const rows = problems
    .map(
      (p) =>
        `<li style="margin:0 0 8px;"><strong>${escapeHtml(p.company)}</strong><br />${escapeHtml(p.issue)}</li>`
    )
    .join("");

  const html = renderEmail({
    eyebrow: "Bevakning av premiumprofiler",
    title: `${problems.length} ${problems.length === 1 ? "profil behöver" : "profiler behöver"} ses över`,
    bodyHtml: `<ul style="margin:0 0 16px;padding-left:18px;">${rows}</ul>`,
    ctaLabel: "Öppna registret",
    ctaHref: `${SITE}/rekrytera`,
  });

  const text = [
    `Bevakning av premiumprofiler — ${problems.length} problem:`,
    "",
    ...problems.map((p) => `- ${p.company}: ${p.issue}`),
  ].join("\n");

  return send({
    from: AVSANDARE.admin,
    to: admins,
    subject: `Premiumprofiler att se över (${problems.length})`,
    html,
    text,
  });
}

// ============================================================
// 5. Kontaktformulär — auto-svar till avsändaren
// ============================================================
export async function sendContactAutoReply({ to, name }) {
  const html = renderEmail({
    bodyHtml: `
      <p style="margin:0 0 16px;">Hej${name ? " " + escapeHtml(name.split(" ")[0]) : ""}!</p>
      <p style="margin:0;">Tack att du hör av dig. Vi har mottagit ditt mejl och återkommer till dig snarast möjligt.</p>
    `,
  });
  const text = `Hej${name ? " " + name.split(" ")[0] : ""}!

Tack att du hör av dig. Vi har mottagit ditt mejl och återkommer till dig snarast möjligt.

— Recruitable`;

  return send({
    from: AVSANDARE.info,
    replyTo: SVARA_TILL,
    to,
    subject: "Vi har tagit emot ditt meddelande",
    html,
    text,
  });
}

// ============================================================
// 6. Kontaktformulär — notis till PLATTFORMSADMIN
// ============================================================
export async function sendContactNotificationToAdmin({ name, email, message }) {
  const admins = notisEmails();
  if (!admins.length) {
    console.error("PLATFORM_ADMIN_EMAILS saknas — kan inte skicka kontaktnotis.");
    return null;
  }

  const html = renderEmail({
    eyebrow: "Nytt meddelande via kontaktformuläret",
    title: name,
    bodyHtml: `
      <p style="margin:0 0 16px;color:#6b7573;font-size:14px;">${escapeHtml(email)}</p>
      <p style="white-space:pre-wrap;margin:0;">${escapeHtml(message)}</p>
    `,
    footerHtml: `Svara direkt på det här mejlet så går det till ${escapeHtml(email)}.`,
  });
  const text = `Nytt meddelande via kontaktformuläret

${name} (${email})
"${message}"`;

  return send({
    from: AVSANDARE.admin,
    to: admins,
    replyTo: email,
    subject: `Nytt meddelande — ${name}`,
    html,
    text,
  });
}

// ============================================================
// 6. Notis till PLATTFORMSADMIN om en ny kontoansökan
// Utan den upptäcks en ansökan bara av den som råkar titta i
// databasen — och den som sökt får vänta på besked som aldrig kommer.
// ============================================================
export async function sendKontoansokanTillAdmins(ansokan) {
  const admins = notisEmails();
  if (!admins.length) {
    console.error("Ingen notismottagare konfigurerad (NOTIS_EMAILS eller PLATFORM_ADMIN_EMAILS) — kan inte skicka notis om kontoansökan.");
    return null;
  }

  const html = renderEmail({
    eyebrow: "Ny kontoansökan att granska",
    title: ansokan.companyName,
    bodyHtml: `
      <p style="margin:0 0 8px;">Org.nummer ${escapeHtml(ansokan.orgNumber)}</p>
      <p style="margin:0 0 8px;">${escapeHtml(ansokan.address)}</p>
      <p style="margin:0 0 16px;">${escapeHtml(ansokan.email)} · ${escapeHtml(ansokan.website)}</p>
    `,
    ctaLabel: "Granska ansökan",
    ctaHref: `${SITE}/admin/kontoansokningar`,
  });

  const text = `Ny kontoansökan att granska: ${ansokan.companyName}

Org.nummer: ${ansokan.orgNumber}
Adress: ${ansokan.address}
E-post: ${ansokan.email}
Webbplats: ${ansokan.website}

Granska: ${SITE}/admin/kontoansokningar`;

  return send({
    from: AVSANDARE.admin,
    replyTo: ansokan.email,
    to: admins,
    subject: `Ny kontoansökan — ${ansokan.companyName}`,
    html,
    text,
  });
}

// ============================================================
// 7. Besked till BOLAGET när kontot godkänts
// Registreringen lovar "ni får besked så snart kontot är godkänt".
// Det här är det beskedet.
// ============================================================
export async function sendKontoGodkantTillBolag({ to, companyName, companyId, slug }) {
  // Slugen när den finns — ett nyss skapat bolag kan hinna före backfyllningen,
  // och då fungerar id:t precis som förut via omdirigeringen.
  const profilUrl = `${SITE}/bolag/${slug || companyId}`;
  const html = renderEmail({
    eyebrow: "Ert konto är klart",
    title: companyName,
    bodyHtml: `
      <p style="margin:0 0 16px;">Du är nu bolagets administratör och kan fylla i er profil — beskrivning, yrkesområden, logotyp och kontaktuppgifter. Även nyckeltalen är era: omsättning, medarbetare och grundat kommer från Bolagsverket och årsredovisningar tills ni skriver era egna, och profilen visar då att uppgiften kommer från er.</p>
      <p style="margin:0 0 16px;">Under Konto på Mina sidor bjuder du in kollegor, som då också kan svara på förfrågningar.</p>
      <p style="margin:0 0 16px;">Er profil finns på ${profilUrl}.</p>
    `,
    ctaLabel: "Logga in och fyll i profilen",
    ctaHref: `${SITE}/mina-sidor`,
  });

  const text = `Ert konto är klart — ${companyName}

Du är nu bolagets administratör och kan fylla i er profil: beskrivning, yrkesområden, logotyp och kontaktuppgifter. Även nyckeltalen är era — omsättning, medarbetare och grundat kommer från Bolagsverket och årsredovisningar tills ni skriver era egna.

Under Konto på Mina sidor bjuder du in kollegor, som då också kan svara på förfrågningar.

Er profil: ${profilUrl}
Logga in: ${SITE}/mina-sidor`;

  return send({
    from: AVSANDARE.info,
    replyTo: SVARA_TILL,
    to,
    subject: `Ert konto på Recruitable är klart`,
    html,
    text,
  });
}

// ============================================================
// 7b. Kvitto till den som väntar på granskning
// Skickas när adressen är bekräftad. Säger vad som händer och när, så att
// tystnaden fram till beslutet inte ser ut som att något gått fel.
// ============================================================
export async function sendAnsokanMottagenTillBolag({ to, companyName }) {
  const html = renderEmail({
    eyebrow: "Vi har tagit emot er ansökan",
    title: companyName,
    bodyHtml: `
      <p style="margin:0 0 16px;">Adressen är bekräftad. Eftersom den inte kunde kopplas till bolaget automatiskt kontrollerar en person på Recruitable ansökan.</p>
      <p style="margin:0;">Det tar vanligtvis en till två arbetsdagar, och du får besked via mejl. Har du frågor är det bara att svara på det här mejlet.</p>
    `,
  });

  const text = `Vi har tagit emot er ansökan — ${companyName}

Adressen är bekräftad. Eftersom den inte kunde kopplas till bolaget automatiskt kontrollerar en person på Recruitable ansökan.

Det tar vanligtvis en till två arbetsdagar, och du får besked via mejl. Har du frågor är det bara att svara på det här mejlet.`;

  return send({
    from: AVSANDARE.info,
    replyTo: SVARA_TILL,
    to,
    subject: `Vi har tagit emot er ansökan för ${companyName}`,
    html,
    text,
  });
}

// ============================================================
// 7c. Besked till den som fått nej, eller fått sin tillgång återkallad
// ============================================================
export async function sendKontoAvslagetTillBolag({ to, companyName, anledning, aterkallad = false }) {
  const inledning = aterkallad
    ? `Din tillgång till ${companyName} på Recruitable har tagits bort.`
    : `Vi kunde inte koppla ditt konto till ${companyName}.`;

  const html = renderEmail({
    eyebrow: aterkallad ? "Tillgången är borttagen" : "Besked om er ansökan",
    title: companyName,
    bodyHtml: `
      <p style="margin:0 0 16px;">${escapeHtml(inledning)}</p>
      ${anledning ? `<p style="margin:0 0 16px;">${escapeHtml(anledning)}</p>` : ""}
      <p style="margin:0;">Tror du att det är fel? Svara på det här mejlet, eller ansök igen med en adress på bolagets domän. Kontot finns kvar.</p>
    `,
    ctaLabel: "Till Mina sidor",
    ctaHref: `${SITE}/mina-sidor`,
  });

  const text = `${inledning}
${anledning ? `\n${anledning}\n` : ""}
Tror du att det är fel? Svara på det här mejlet, eller ansök igen med en adress på bolagets domän. Kontot finns kvar.

Mina sidor: ${SITE}/mina-sidor`;

  return send({
    from: AVSANDARE.info,
    replyTo: SVARA_TILL,
    to,
    subject: `Besked om ${companyName} på Recruitable`,
    html,
    text,
  });
}

// ============================================================
// 7d. Notis till PLATTFORMSADMIN om ett automatiskt övertagande
// Inget väntar på beslut, men det ska gå att se vem som tagit över vad och
// återkalla det om något ser fel ut.
// ============================================================
export async function sendOvertagandeTillAdmins({ companyName, orgNumber, epost, doman }) {
  const admins = notisEmails();
  if (!admins.length) {
    console.error("Ingen notismottagare konfigurerad (NOTIS_EMAILS eller PLATFORM_ADMIN_EMAILS) — kan inte skicka notis om övertagande.");
    return null;
  }

  const html = renderEmail({
    eyebrow: "Bolag övertaget automatiskt",
    title: companyName,
    bodyHtml: `
      <p style="margin:0 0 8px;">Org.nummer ${escapeHtml(orgNumber || "saknas")}</p>
      <p style="margin:0 0 16px;">${escapeHtml(epost)} bekräftade sin adress, och domänen matchar ${escapeHtml(doman || "bolagets webbplats")} i registret.</p>
      <p style="margin:0;">Du behöver inte göra något. Ser det fel ut kan du återkalla tillgången.</p>
    `,
    ctaLabel: "Se övertaganden",
    ctaHref: `${SITE}/admin/kontoansokningar`,
  });

  const text = `Bolag övertaget automatiskt: ${companyName}

Org.nummer: ${orgNumber || "saknas"}
${epost} bekräftade sin adress, och domänen matchar ${doman || "bolagets webbplats"} i registret.

Du behöver inte göra något. Ser det fel ut kan du återkalla tillgången:
${SITE}/admin/kontoansokningar`;

  return send({
    from: AVSANDARE.admin,
    replyTo: epost,
    to: admins,
    subject: `Övertaget — ${companyName}`,
    html,
    text,
  });
}

// ============================================================
// 8. Besked när ägarskapet för ett bolagskonto flyttats
// Går till båda parter. Den som lämnat ifrån sig ansvaret ska kunna upptäcka
// det om det inte var meningen, och den som tagit över ska veta att
// prenumerationen nu ligger hos dem.
// ============================================================
export async function sendAgarskapFlyttat({ to, companyName, franEpost, tillEpost }) {
  const html = renderEmail({
    eyebrow: "Ansvaret har flyttats",
    title: companyName,
    bodyHtml: `
      <p style="margin:0 0 16px;">Ansvaret för kontot har flyttats från ${escapeHtml(franEpost)} till ${escapeHtml(tillEpost)}.</p>
      <p style="margin:0 0 16px;">Ägaren svarar för prenumerationen och är den enda som kan lägga till eller ta bort administratörer. Övriga administratörer arbetar med profilen och förfrågningarna som förut.</p>
      <p style="margin:0;">Stämmer det inte, hör av er till <a href="mailto:info@recruitable.se" style="color:#0f2229;">info@recruitable.se</a> så reder vi ut det.</p>
    `,
    ctaLabel: "Till Mina sidor",
    ctaHref: `${SITE}/mina-sidor`,
  });

  const text = `Ansvaret har flyttats — ${companyName}

Ansvaret för kontot har flyttats från ${franEpost} till ${tillEpost}.

Ägaren svarar för prenumerationen och är den enda som kan lägga till eller ta bort administratörer.

Stämmer det inte, hör av er till info@recruitable.se.

Mina sidor: ${SITE}/mina-sidor`;

  return send({
    from: AVSANDARE.info,
    replyTo: SVARA_TILL,
    to,
    subject: `Ansvaret för ${companyName} har flyttats`,
    html,
    text,
  });
}

// ============================================================
// 9. Notis till PLATTFORMSADMIN om en begärd sammanslagning
// Ett bolag har bett om att två kort ska bli ett. Ingenting händer
// förrän någon granskat det, så utan notisen ligger ärendet och
// väntar på ett besked som aldrig kommer.
// ============================================================
export async function sendSammanslagningTillAdmins({ upphorande, overlevande, skal, epost, meddelande }) {
  const admins = notisEmails();
  if (!admins.length) {
    console.error("Ingen notismottagare konfigurerad (NOTIS_EMAILS eller PLATFORM_ADMIN_EMAILS) — kan inte skicka notis om sammanslagning.");
    return null;
  }

  const html = renderEmail({
    eyebrow: "Begärd sammanslagning att granska",
    title: `${upphorande} → ${overlevande}`,
    bodyHtml: `
      <p style="margin:0 0 8px;"><strong>Upphör:</strong> ${escapeHtml(upphorande)}</p>
      <p style="margin:0 0 8px;"><strong>Lever vidare:</strong> ${escapeHtml(overlevande)}</p>
      <p style="margin:0 0 8px;"><strong>Skäl:</strong> ${escapeHtml(SKAL[skal] ?? skal)}</p>
      <p style="margin:0 0 16px;"><strong>Begärt av:</strong> ${escapeHtml(epost || "okänd")}</p>
      ${meddelande ? `<p style="margin:0 0 16px;">${escapeHtml(meddelande)}</p>` : ""}
      <p style="margin:0;">Ägarförhållandet går inte att verifiera maskinellt — kontrollera det innan du godkänner.</p>
    `,
    ctaLabel: "Granska ärendet",
    ctaHref: `${SITE}/admin/sammanslagningar`,
  });

  const text = `Begärd sammanslagning att granska

Upphör: ${upphorande}
Lever vidare: ${overlevande}
Skäl: ${SKAL[skal] ?? skal}
Begärt av: ${epost || "okänd"}
${meddelande ? `\n${meddelande}\n` : ""}
Ägarförhållandet går inte att verifiera maskinellt — kontrollera det innan du godkänner.

Granska: ${SITE}/admin/sammanslagningar`;

  return send({
    from: AVSANDARE.admin,
    replyTo: epost || SVARA_TILL,
    to: admins,
    subject: `Begärd sammanslagning — ${upphorande}`,
    html,
    text,
  });
}

// ============================================================
// 10. Besked om beslutet, till båda bolagens administratörer
// Går till fler än den som begärde det: vid ett godkännande flyttas
// det upphörande bolagets administratörer över till det överlevande,
// och de ska inte upptäcka det genom att profilen bytt namn nästa
// gång de loggar in.
// ============================================================
export async function sendSammanslagningBeslut({ to, upphorande, overlevande, godkant, not, profilSlug }) {
  const profilUrl = `${SITE}/bolag/${profilSlug}`;

  const html = renderEmail({
    eyebrow: godkant ? "Sammanslagningen är genomförd" : "Sammanslagningen genomförs inte",
    title: `${upphorande} → ${overlevande}`,
    bodyHtml: godkant
      ? `
        <p style="margin:0 0 16px;">${escapeHtml(upphorande)} visas inte längre som ett eget bolag i registret. Sökningar och länkar leder nu till ${escapeHtml(overlevande)}.</p>
        <p style="margin:0 0 16px;">Orterna, kontoren och administratörerna har flyttats över, så ingen ort försvinner ur sökningen och ingen blir utan inloggning. Tidigare förfrågningar ligger kvar där de kom in.</p>
        ${not ? `<p style="margin:0 0 16px;">${escapeHtml(not)}</p>` : ""}
        <p style="margin:0;">Blev något fel, hör av er till <a href="mailto:info@recruitable.se" style="color:#0f2229;">info@recruitable.se</a> — beslutet går att ta tillbaka.</p>
      `
      : `
        <p style="margin:0 0 16px;">Vi genomför inte sammanslagningen av ${escapeHtml(upphorande)} och ${escapeHtml(overlevande)}. Båda bolagen ligger kvar som de är.</p>
        ${not ? `<p style="margin:0 0 16px;">${escapeHtml(not)}</p>` : ""}
        <p style="margin:0;">Vill ni veta mer om skälet, svara på det här mejlet.</p>
      `,
    ctaLabel: godkant ? "Till profilen" : "Till Mina sidor",
    ctaHref: godkant ? profilUrl : `${SITE}/mina-sidor`,
  });

  const text = godkant
    ? `Sammanslagningen är genomförd — ${upphorande} → ${overlevande}

${upphorande} visas inte längre som ett eget bolag i registret. Sökningar och länkar leder nu till ${overlevande}.

Orterna, kontoren och administratörerna har flyttats över. Tidigare förfrågningar ligger kvar där de kom in.
${not ? `\n${not}\n` : ""}
Blev något fel, hör av er till info@recruitable.se — beslutet går att ta tillbaka.

Profilen: ${profilUrl}`
    : `Sammanslagningen genomförs inte — ${upphorande} → ${overlevande}

Vi genomför inte sammanslagningen. Båda bolagen ligger kvar som de är.
${not ? `\n${not}\n` : ""}
Vill ni veta mer om skälet, svara på det här mejlet.

Mina sidor: ${SITE}/mina-sidor`;

  return send({
    from: AVSANDARE.info,
    replyTo: SVARA_TILL,
    to,
    subject: godkant
      ? `${upphorande} är nu sammanslaget med ${overlevande}`
      : `Er begäran om sammanslagning av ${upphorande}`,
    html,
    text,
  });
}

// ============================================================
// 11. Notis till PLATTFORMSADMIN om nyupptäckta avregistrerade bolag
// Registerkontrollen (/api/cron/bolagsverket-koll) döljer aldrig något
// själv — den lägger ett ärende på bordet. Utan det här mejlet syns
// ärendet bara för den som råkar öppna kön.
// ============================================================
export async function sendAvregistreradeTillAdmins({ bolag }) {
  const admins = notisEmails();
  if (!admins.length) {
    console.error("Ingen notismottagare konfigurerad — kan inte skicka notis om avregistrerade bolag.");
    return null;
  }

  const rader = bolag
    .map((b) => `<li>${escapeHtml(b.namn)} · ${escapeHtml(b.orgnr)} · avregistrerat ${escapeHtml(b.datum)}</li>`)
    .join("");

  const html = renderEmail({
    eyebrow: "Registerkontroll mot Bolagsverket",
    title:
      bolag.length === 1
        ? "Ett bolag i registret är avregistrerat"
        : `${bolag.length} bolag i registret är avregistrerade`,
    bodyHtml: `
      <ul style="margin:0 0 16px;padding-left:20px;">${rader}</ul>
      <p style="margin:0;">Bolagen visas fortfarande i sökningen. Ta ställning i kön: gick verksamheten över till ett annat bolag slås de ihop, annars tas de ur registret.</p>
    `,
    ctaLabel: "Till kön",
    ctaHref: `${SITE}/admin/sammanslagningar`,
  });

  const text = `Registerkontroll mot Bolagsverket

${bolag.map((b) => `- ${b.namn} · ${b.orgnr} · avregistrerat ${b.datum}`).join("\n")}

Bolagen visas fortfarande i sökningen. Ta ställning i kön: gick verksamheten över till ett annat bolag slås de ihop, annars tas de ur registret.

Till kön: ${SITE}/admin/sammanslagningar`;

  return send({
    from: AVSANDARE.admin,
    replyTo: SVARA_TILL,
    to: admins,
    subject:
      bolag.length === 1
        ? `Avregistrerat bolag i registret — ${bolag[0].namn}`
        : `${bolag.length} avregistrerade bolag i registret`,
    html,
    text,
  });
}

// ============================================================
// 12. Besked till KUNDEN när ett bolag ACCEPTERAT deras förfrågan
// Kunden fick tidigare ingenting alls: kvitto vid inskickandet, och
// sedan tystnad oavsett vad bolagen gjorde.
//
// Bara accept skickas härifrån, och den skickas direkt — kunden ska veta
// samma stund att någon hör av sig. Nekanden går i stället som en samlad
// dygnssammanställning, se sendDeclineSummaryToRequester nedan.
// ============================================================
export async function sendAcceptanceToRequester({ to, requesterName, companyName, companySlug, message, searchRole, city }) {
  const tilltal = requesterName ? `Hej ${escapeHtml(requesterName)},` : "Hej,";
  const behov = [searchRole, city].filter(Boolean).join(" i ");
  const omForfragan = behov ? ` om ${escapeHtml(behov)}` : "";
  const profilUrl = companySlug ? `${SITE}/bolag/${companySlug}` : null;

  // Bolagets egna ord, tydligt avskilda från våra. Kunden ska aldrig behöva
  // gissa om en formulering kommer från Recruitable eller från bolaget.
  const meddelandeHtml = message
    ? `<blockquote style="margin:18px 0;padding:12px 16px;border-left:3px solid #d97b3f;background:#faf8f5;font-size:14.5px;">
         ${escapeHtml(message)}
         <span style="display:block;margin-top:8px;font-size:12.5px;color:#828b89;">— ${escapeHtml(companyName)}</span>
       </blockquote>`
    : "";

  const html = renderEmail({
    eyebrow: "Svar på er förfrågan",
    title: `${companyName} tar kontakt med er`,
    bodyHtml: `
      <p style="margin:0 0 16px;">${tilltal}</p>
      <p style="margin:0 0 16px;"><strong>${escapeHtml(companyName)}</strong> har accepterat er förfrågan${omForfragan} och hör av sig direkt till er inom kort.</p>
      ${meddelandeHtml}
      <p style="margin:0;">Ni behöver inte göra något — de kontaktar er på de uppgifter ni lämnade.</p>
    `,
    ctaLabel: profilUrl ? `Om ${companyName}` : null,
    ctaHref: profilUrl,
  });

  const text = `${requesterName ? `Hej ${requesterName},` : "Hej,"}

${companyName} har accepterat er förfrågan${behov ? ` om ${behov}` : ""} och hör av sig direkt till er inom kort.
${message ? `\n"${message}"\n— ${companyName}\n` : ""}
Ni behöver inte göra något — de kontaktar er på de uppgifter ni lämnade.

— Recruitable`;

  return send({
    from: AVSANDARE.forfragan,
    replyTo: SVARA_TILL,
    to,
    subject: `${companyName} tar kontakt med er — svar på er förfrågan`,
    html,
    text,
  });
}

// ============================================================
// 13. Sammanställning till KUNDEN över bolag som tackat nej
// Skickas av /api/cron/nekanden en gång per dygn, i stället för
// ett mejl per nekande bolag. Den som frågat tio bolag ska inte få
// tio besvikelser i rad — och framför allt: ett samlat besked kan
// säga något ett enskilt inte kan, nämligen hur det gick för
// förfrågan som helhet.
// ============================================================
export async function sendDeclineSummaryToRequester({ to, requesterName, nekande, kvarVantande, antalAccepterade, searchRole, city }) {
  const tilltal = requesterName ? `Hej ${escapeHtml(requesterName)},` : "Hej,";
  const behov = [searchRole, city].filter(Boolean).join(" i ");
  const omForfragan = behov ? ` om ${escapeHtml(behov)}` : "";
  const flera = nekande.length > 1;

  const listaHtml = nekande
    .map(
      (n) => `
      <li style="margin:0 0 12px;">
        <strong>${escapeHtml(n.companyName)}</strong>
        ${
          n.message
            ? `<span style="display:block;margin-top:4px;color:#3d4644;font-size:14px;">”${escapeHtml(n.message)}”</span>`
            : ""
        }
      </li>`
    )
    .join("");

  // Det viktigaste i mejlet är inte vilka som tackat nej, utan om förfrågan
  // fortfarande lever. Den meningen står först.
  const lage = antalAccepterade
    ? `${antalAccepterade === 1 ? "Ett bolag har" : `${antalAccepterade} bolag har`} tackat ja och hör av sig till er.`
    : kvarVantande
      ? `${kvarVantande === 1 ? "Ett bolag har" : `${kvarVantande} bolag har`} ännu inte svarat.`
      : "Därmed har alla bolag ni frågade svarat.";

  const html = renderEmail({
    eyebrow: "Svar på er förfrågan",
    title: flera ? `${nekande.length} bolag har tackat nej` : `${nekande[0].companyName} har tackat nej`,
    bodyHtml: `
      <p style="margin:0 0 16px;">${tilltal}</p>
      <p style="margin:0 0 16px;">${flera ? "Följande bolag har" : "Bolaget nedan har"} tackat nej till er förfrågan${omForfragan}:</p>
      <ul style="margin:0 0 18px;padding-left:20px;">${listaHtml}</ul>
      <p style="margin:0 0 16px;">${lage}</p>
      ${
        antalAccepterade || kvarVantande
          ? ""
          : `<p style="margin:0;">Vill ni fråga fler bolag finns hela registret kvar att söka i.</p>`
      }
    `,
    ctaLabel: antalAccepterade ? null : "Sök fler bolag",
    ctaHref: antalAccepterade ? null : `${SITE}/rekrytera`,
  });

  const listaText = nekande
    .map((n) => `- ${n.companyName}${n.message ? `\n  ”${n.message}”` : ""}`)
    .join("\n");

  const text = `${requesterName ? `Hej ${requesterName},` : "Hej,"}

${flera ? "Följande bolag har" : "Bolaget nedan har"} tackat nej till er förfrågan${behov ? ` om ${behov}` : ""}:

${listaText}

${antalAccepterade
  ? `${antalAccepterade === 1 ? "Ett bolag har" : `${antalAccepterade} bolag har`} tackat ja och hör av sig till er.`
  : kvarVantande
    ? `${kvarVantande === 1 ? "Ett bolag har" : `${kvarVantande} bolag har`} ännu inte svarat.`
    : `Därmed har alla bolag ni frågade svarat. Vill ni fråga fler: ${SITE}/rekrytera`}

— Recruitable`;

  return send({
    from: AVSANDARE.forfragan,
    replyTo: SVARA_TILL,
    to,
    subject: flera
      ? `${nekande.length} bolag har tackat nej — svar på er förfrågan`
      : `${nekande[0].companyName} har tackat nej — svar på er förfrågan`,
    html,
    text,
  });
}

// ============================================================
// Inbjudan till en KOLLEGA att administrera bolagets konto
// Skickas när ägaren bjuder in någon på Mina sidor → Konto. Länken är en
// engångslänk som gäller i en vecka; den som klickar kopplas direkt till
// bolaget, utan granskning, eftersom ägaren redan gått i god för adressen.
// ============================================================
export async function sendInbjudanTillKollega({ to, companyName, franEpost, token, giltigDagar }) {
  const lank = `${SITE}/inbjudan/${token}`;
  const html = renderEmail({
    eyebrow: "Inbjudan",
    title: `Administrera ${companyName} på Recruitable`,
    bodyHtml: `
      <p style="margin:0 0 16px;">${escapeHtml(franEpost)} har bjudit in dig att administrera ${escapeHtml(companyName)} på Recruitable — svara på förfrågningar från kunder och hålla bolagets profil uppdaterad.</p>
      <p style="margin:0;">Klicka på knappen för att gå med. Du väljer ett lösenord eller loggar in med en kod via mejl.</p>
    `,
    ctaLabel: "Gå med",
    ctaHref: lank,
    footerHtml: `Länken gäller i ${giltigDagar} dagar och kan bara användas en gång. Väntade du dig inte det här mejlet kan du bortse från det.`,
  });

  const text = `${franEpost} har bjudit in dig att administrera ${companyName} på Recruitable.

Gå med: ${lank}

Länken gäller i ${giltigDagar} dagar och kan bara användas en gång. Väntade du dig inte det här mejlet kan du bortse från det.

— Recruitable`;

  return send({
    from: AVSANDARE.info,
    replyTo: SVARA_TILL,
    to,
    subject: `Inbjudan att administrera ${companyName} på Recruitable`,
    html,
    text,
  });
}

// ============================================================
// Påminnelse till Recruitable om kontoansökningar som väntat för länge.
// Registreringen lovar besked inom en till två arbetsdagar. Skickas från
// /api/cron/granskningspaminnelse vardagsmorgnar, ett samlat mejl, och bara
// när något faktiskt väntat för länge.
// ============================================================
export async function sendGranskningspaminnelse(ansokningar) {
  const admins = notisEmails();
  if (!admins.length) {
    console.error("Ingen notismottagare konfigurerad (NOTIS_EMAILS eller PLATFORM_ADMIN_EMAILS) — kan inte påminna om kontoansökningar.");
    return null;
  }

  const antal = ansokningar.length;
  const rubrik = antal === 1 ? "1 ansökan har väntat för länge" : `${antal} ansökningar har väntat för länge`;
  const rad = (a) => `${a.companyName} — ${a.arbetsdagar} arbetsdagar sedan ${a.inskickad}${a.nyttBolag ? " (nytt bolag)" : ""}`;

  const html = renderEmail({
    eyebrow: "Kontoansökningar",
    title: rubrik,
    bodyHtml: `
      <p style="margin:0 0 12px;">Vi lovar besked inom en till två arbetsdagar. De här har väntat längre:</p>
      <ul style="margin:0 0 16px;padding-left:20px;">
        ${ansokningar.map((a) => `<li style="margin:0 0 6px;">${escapeHtml(rad(a))}</li>`).join("")}
      </ul>
    `,
    ctaLabel: "Öppna granskningskön",
    ctaHref: `${SITE}/admin/kontoansokningar`,
  });

  const text = `${rubrik}

Vi lovar besked inom en till två arbetsdagar. De här har väntat längre:

${ansokningar.map((a) => `- ${rad(a)}`).join("\n")}

Granska: ${SITE}/admin/kontoansokningar`;

  return send({
    from: AVSANDARE.admin,
    to: admins,
    subject: `Påminnelse: ${rubrik}`,
    html,
    text,
  });
}
