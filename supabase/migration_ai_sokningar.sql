-- Mätning av AI-sökfältet: vad besökarna skriver, hur det tolkas, hur många
-- bolag det ger och om tolkningen höll hela vägen till en skickad förfrågan.
--
-- Ingen IP-adress, ingen user agent och ingen koppling till förfrågan eller
-- avsändaren. Texten rensas från e-postadresser, telefonnummer och länkar
-- innan den sparas (lib/aiSokLogg.js). Raderna rensas efter 180 dagar, se
-- längst ner.
--
-- Kör i Supabase: Project → SQL Editor → New query → klistra in → Run.

create table if not exists ai_sokningar (
  id uuid primary key default gen_random_uuid(),
  skapad timestamptz not null default now(),
  -- Besökarens text, rensad och kapad till 350 tecken.
  text text not null,
  -- Tolkat av modellen (true) eller av reservtolkningen utan AI (false).
  ai boolean not null,
  -- Det filter sökningen landade på efter vidgningen, och vad modellen först
  -- svarade, så att det syns när ett filter fått släppas.
  omrade text,
  tjanst text,
  ort text,
  -- Kilometer runt orten när orten ensam hade för få bolag (lib/narOmrade.js).
  radie smallint,
  antal integer,
  start text,
  tolkat jsonb not null default '{}',
  traffar integer,
  -- Vad besökaren gjorde sedan.
  andrad boolean not null default false,
  betyg smallint check (betyg in (-1, 1)),
  forfragan_skickad boolean not null default false
);

create index if not exists ai_sokningar_skapad_idx on ai_sokningar (skapad desc);

alter table ai_sokningar enable row level security;
-- Medvetet utan policyer: bara service role-nyckeln skriver och läser, som för
-- site_events.

-- Gallring. Körs för hand eller av ett schemalagt jobb; 180 dagar räcker för
-- att jämföra före och efter en ändring i tolkningen.
-- delete from ai_sokningar where skapad < now() - interval '180 days';
