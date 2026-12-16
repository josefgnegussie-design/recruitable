-- AI-granskning av bolagens yrkesområden.
--
-- Agenten (lib/yrkesomradesGranskning.js) läser bolagsnamn, bolagsordning,
-- beskrivning och webbplats och föreslår yrkesområden. Förslagen hamnar här.
-- Bara härledda områden kan skrivas automatiskt, och bara när
-- YRKESOMRADEN_AUTO=1 är satt. Allt annat väntar på beslut i
-- /admin/yrkesomraden. Områden som bolagen själva angett ändras aldrig utan
-- att en människa godkänt det.

alter table public.companies add column if not exists ai_granskad_at timestamptz;

create table if not exists public.yrkesomrade_forslag (
  id bigint generated always as identity primary key,
  company_id integer not null references public.companies(id) on delete cascade,
  nuvarande text[] not null default '{}',
  forslag text[] not null default '{}',
  sakerhet text not null check (sakerhet in ('hög', 'medel', 'låg')),
  ar_bemanningsbolag boolean not null default true,
  motivering text,
  belagg text,
  modell text,
  status text not null default 'ny' check (status in ('ny', 'tillampad', 'godkand', 'avvisad')),
  skapad_at timestamptz not null default now(),
  beslutad_at timestamptz,
  beslutad_av text
);

create index if not exists yrkesomrade_forslag_ny_idx
  on public.yrkesomrade_forslag (status, skapad_at) where status = 'ny';
create index if not exists yrkesomrade_forslag_bolag_idx
  on public.yrkesomrade_forslag (company_id);
create index if not exists companies_ai_granskad_idx
  on public.companies (ai_granskad_at nulls first);

-- Bara serverns administratörsklient läser och skriver. Inga policyer betyder
-- att varken anon eller inloggade användare kommer åt tabellen.
alter table public.yrkesomrade_forslag enable row level security;
