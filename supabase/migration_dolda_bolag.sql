-- Dolda bolag.
--
-- Recruitable visar ett urval av registret: bolagen i Josefs registerlista
-- (omsättning minst 5 Mkr). Övriga bolag finns kvar i tabellen men döljs ur
-- sökning, karta, räkningar, närliggande bolag och upphandlingsmatchning.
-- Profilerna går fortfarande att nå på sin adress, och ett bolag som tar över
-- sin profil visas igen automatiskt.
--
-- dold_at är inte samma sak som retired_at: ett dolt bolag har inte upphört,
-- och profilen ska inte säga att det har det.

alter table public.companies add column if not exists dold_at timestamptz;
alter table public.companies add column if not exists dold_skal text;

create index if not exists companies_synliga_idx
  on public.companies (id) where retired_at is null and dold_at is null;
