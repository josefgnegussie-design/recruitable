-- Krediter: bolagen betalar per förfrågan de låser upp, med förbetalda krediter.
--
-- Ersätter Premium-prenumerationen. Kolumnerna för premium på companies och
-- offices lämnas orörda tills det nya flödet gått en tid i drift.
--
-- Två tabeller:
--   kreditposter    — en rad per köp eller tilldelning, med eget utgångsdatum.
--                     Saldot är summan av "kvar" på poster som inte gått ut.
--   kredithandelser — en rad per händelse: köp, startkrediter, upplåsning,
--                     utgång. Historiken i dashboarden och underlaget för
--                     bokföringen.
--
-- Bokföringen: köpta krediter är en skuld till kunden (förutbetald intäkt)
-- tills de förbrukas eller går ut. Varje upplåsning och utgång av en köpt
-- kredit bär därför sitt värde i intakt_ore — det belopp som går från skuld
-- till intäkt. Värdet räknas så att en posts alla händelser summerar exakt
-- till vad bolaget betalade för den, utan avrundningsrester.
--
-- Allt skrivs och läses med service role. Inga RLS-policyer: bolagen ska inte
-- kunna ändra sitt saldo, och läser det genom servern.
--
-- Kör i Supabase SQL Editor, före driftsättningen av koden.

create table if not exists kreditposter (
  id uuid primary key default gen_random_uuid(),
  company_id integer not null references companies(id) on delete cascade,
  -- kop: betalt via Stripe. start: gratis när profilen tagits över.
  -- manuell: tilldelat av Recruitable, t.ex. som ersättning.
  typ text not null check (typ in ('kop', 'start', 'manuell')),
  antal integer not null check (antal > 0),
  kvar integer not null check (kvar >= 0 and kvar <= antal),
  -- Vad bolaget betalade för posten, i öre exklusive moms. Null för gratis poster.
  belopp_ore integer check (belopp_ore is null or belopp_ore >= 0),
  giltig_till timestamptz not null,
  -- Ett köp får bara ge krediter en gång, även om Stripe levererar samma
  -- event två gånger.
  stripe_checkout_session_id text unique,
  kvitto_url text,
  created_at timestamptz not null default now()
);

-- Ett bolag får startkrediter en gång.
create unique index if not exists kreditposter_en_startpost
  on kreditposter (company_id) where typ = 'start';

create index if not exists kreditposter_bolag_idx
  on kreditposter (company_id, giltig_till);

create table if not exists kredithandelser (
  id bigint generated always as identity primary key,
  company_id integer not null references companies(id) on delete cascade,
  post_id uuid references kreditposter(id) on delete set null,
  typ text not null check (typ in ('kop', 'start', 'manuell', 'upplasning', 'utgang')),
  -- Positivt när krediter tillkommer, negativt när de dras eller går ut.
  antal integer not null check (antal <> 0),
  -- Det som går från skuld till intäkt, i öre exkl. moms. Bara för upplåsning
  -- och utgång av köpta krediter; null annars.
  intakt_ore integer,
  inquiry_recipient_id uuid references inquiry_recipients(id) on delete set null,
  user_id uuid,
  created_at timestamptz not null default now()
);

create index if not exists kredithandelser_bolag_idx
  on kredithandelser (company_id, created_at desc);

-- När förfrågan låstes upp och vad det kostade. upplast_at är det som avgör
-- att kontaktuppgifterna lämnas ut: ett bolag som låst upp och sedan tackar nej
-- har betalat för leaden och ska inte tappa den. Förfrågningar som accepterades
-- före krediterna har status = 'accepted' men ingen upplast_at.
alter table inquiry_recipients add column if not exists upplast_at timestamptz;
alter table inquiry_recipients add column if not exists krediter_dragna integer;

alter table kreditposter enable row level security;
alter table kredithandelser enable row level security;

grant all on kreditposter, kredithandelser to service_role;
grant usage, select on sequence kredithandelser_id_seq to service_role;


-- Värdet av de "tagna" första n krediterna i en post. Skillnaden mellan två
-- anrop är värdet av krediterna däremellan; summerat över hela posten blir det
-- exakt belopp_ore.
create or replace function kredit_varde(p_belopp integer, p_antal integer, p_forbrukade integer)
returns integer
language sql immutable
as $$
  select case when p_belopp is null then null
              else floor(p_belopp::numeric * p_forbrukade / p_antal)::integer end
$$;


-- Bolagets saldo: krediter kvar i poster som inte gått ut.
create or replace function kredit_saldo(p_company integer)
returns integer
language sql stable
as $$
  select coalesce(sum(kvar), 0)::integer
    from kreditposter
   where company_id = p_company and kvar > 0 and giltig_till > now()
$$;


-- Ger bolaget startkrediter om det inte redan fått dem. Säker att anropa hur
-- ofta som helst. Returnerar true när krediterna delades ut nu.
create or replace function kredit_sakerstall_start(p_company integer, p_antal integer, p_dagar integer)
returns boolean
language plpgsql
as $$
declare
  v_post uuid;
begin
  insert into kreditposter (company_id, typ, antal, kvar, giltig_till)
  values (p_company, 'start', p_antal, p_antal, now() + make_interval(days => p_dagar))
  on conflict (company_id) where typ = 'start' do nothing
  returning id into v_post;

  if v_post is null then
    return false;
  end if;

  insert into kredithandelser (company_id, post_id, typ, antal)
  values (p_company, v_post, 'start', p_antal);
  return true;
end;
$$;


-- Lägger till ett betalt köp. Returnerar true om köpet är nytt, false om
-- samma Stripe-session redan registrerats.
create or replace function kredit_lagg_till_kop(
  p_company integer,
  p_session text,
  p_antal integer,
  p_belopp_ore integer,
  p_dagar integer,
  p_kvitto_url text
)
returns boolean
language plpgsql
as $$
declare
  v_post uuid;
begin
  insert into kreditposter (company_id, typ, antal, kvar, belopp_ore, giltig_till, stripe_checkout_session_id, kvitto_url)
  values (p_company, 'kop', p_antal, p_antal, p_belopp_ore, now() + make_interval(days => p_dagar), p_session, p_kvitto_url)
  on conflict (stripe_checkout_session_id) do nothing
  returning id into v_post;

  if v_post is null then
    return false;
  end if;

  insert into kredithandelser (company_id, post_id, typ, antal)
  values (p_company, v_post, 'kop', p_antal);
  return true;
end;
$$;


-- Låser upp en förfrågan och drar krediter, i en och samma transaktion.
--
-- Mottagarraden låses först, så att två klick på samma förfrågan inte drar två
-- gånger. Därefter låses bolagets poster, så att två samtidiga upplåsningar av
-- olika förfrågningar inte drar från samma kredit. Gratis krediter används före
-- köpta, och inom varje sort den som går ut först.
--
-- Svar (jsonb):
--   { ok: true,  dragna, saldo, redan }  — upplåst (redan = var det sedan tidigare)
--   { ok: false, fel: 'saknas' }          — mottagarraden finns inte
--   { ok: false, fel: 'saknar_krediter', saldo, kostnad }
create or replace function kredit_las_upp(
  p_recipient uuid,
  p_user uuid,
  p_kostnad integer,
  p_meddelande text
)
returns jsonb
language plpgsql
as $$
declare
  v_rad inquiry_recipients%rowtype;
  v_saldo integer;
  v_kvar_att_dra integer;
  v_tas integer;
  v_post record;
begin
  if p_kostnad is null or p_kostnad < 1 then
    raise exception 'Ogiltig kostnad: %', p_kostnad;
  end if;

  select * into v_rad from inquiry_recipients where id = p_recipient for update;
  if not found then
    return jsonb_build_object('ok', false, 'fel', 'saknas');
  end if;

  -- Redan upplåst, eller accepterad innan krediterna fanns: inget dras.
  if v_rad.upplast_at is not null or v_rad.status = 'accepted' then
    update inquiry_recipients
       set status = 'accepted',
           responded_at = coalesce(responded_at, now()),
           response_message = coalesce(p_meddelande, response_message)
     where id = p_recipient;
    return jsonb_build_object('ok', true, 'dragna', 0, 'redan', true,
                              'saldo', kredit_saldo(v_rad.company_id));
  end if;

  -- Låser bolagets giltiga poster i en fast ordning.
  perform 1 from kreditposter
   where company_id = v_rad.company_id and kvar > 0 and giltig_till > now()
   order by id
   for update;

  v_saldo := kredit_saldo(v_rad.company_id);
  if v_saldo < p_kostnad then
    return jsonb_build_object('ok', false, 'fel', 'saknar_krediter',
                              'saldo', v_saldo, 'kostnad', p_kostnad);
  end if;

  v_kvar_att_dra := p_kostnad;
  for v_post in
    select id, antal, kvar, belopp_ore
      from kreditposter
     where company_id = v_rad.company_id and kvar > 0 and giltig_till > now()
     order by (typ = 'kop'), giltig_till, created_at
  loop
    exit when v_kvar_att_dra = 0;
    v_tas := least(v_post.kvar, v_kvar_att_dra);

    update kreditposter set kvar = kvar - v_tas where id = v_post.id;

    insert into kredithandelser (company_id, post_id, typ, antal, intakt_ore, inquiry_recipient_id, user_id)
    values (
      v_rad.company_id, v_post.id, 'upplasning', -v_tas,
      kredit_varde(v_post.belopp_ore, v_post.antal, v_post.antal - v_post.kvar + v_tas)
        - kredit_varde(v_post.belopp_ore, v_post.antal, v_post.antal - v_post.kvar),
      p_recipient, p_user
    );

    v_kvar_att_dra := v_kvar_att_dra - v_tas;
  end loop;

  update inquiry_recipients
     set status = 'accepted',
         responded_at = now(),
         response_message = p_meddelande,
         upplast_at = now(),
         krediter_dragna = p_kostnad
   where id = p_recipient;

  return jsonb_build_object('ok', true, 'dragna', p_kostnad, 'redan', false,
                            'saldo', v_saldo - p_kostnad);
end;
$$;


-- Bokför krediter som gått ut. Körs dagligen av /api/cron/kreditutgang.
-- Resten av en köpt posts värde blir intäkt i och med utgången.
-- Returnerar antalet poster som gick ut.
create or replace function kredit_forfall()
returns integer
language plpgsql
as $$
declare
  v_post record;
  v_antal integer := 0;
begin
  for v_post in
    select id, company_id, antal, kvar, belopp_ore
      from kreditposter
     where kvar > 0 and giltig_till <= now()
     for update skip locked
  loop
    insert into kredithandelser (company_id, post_id, typ, antal, intakt_ore)
    values (
      v_post.company_id, v_post.id, 'utgang', -v_post.kvar,
      kredit_varde(v_post.belopp_ore, v_post.antal, v_post.antal)
        - kredit_varde(v_post.belopp_ore, v_post.antal, v_post.antal - v_post.kvar)
    );
    update kreditposter set kvar = 0 where id = v_post.id;
    v_antal := v_antal + 1;
  end loop;
  return v_antal;
end;
$$;


-- Skulden till kunderna just nu: värdet av köpta krediter som varken
-- förbrukats eller gått ut, i öre exkl. moms. Underlag för bokslutet.
create or replace function kredit_skuld()
returns bigint
language sql stable
as $$
  select coalesce(sum(belopp_ore - kredit_varde(belopp_ore, antal, antal - kvar)), 0)::bigint
    from kreditposter
   where typ = 'kop' and kvar > 0
$$;


-- Bara servern (service role) får anropa funktionerna. Supabase ger nya
-- funktioner execute till anon och authenticated som standard, så de dras in
-- uttryckligen och inte bara från public.
revoke all on function kredit_varde(integer, integer, integer) from public, anon, authenticated;
revoke all on function kredit_saldo(integer) from public, anon, authenticated;
revoke all on function kredit_sakerstall_start(integer, integer, integer) from public, anon, authenticated;
revoke all on function kredit_lagg_till_kop(integer, text, integer, integer, integer, text) from public, anon, authenticated;
revoke all on function kredit_las_upp(uuid, uuid, integer, text) from public, anon, authenticated;
revoke all on function kredit_forfall() from public, anon, authenticated;
revoke all on function kredit_skuld() from public, anon, authenticated;

grant execute on function kredit_varde(integer, integer, integer) to service_role;
grant execute on function kredit_saldo(integer) to service_role;
grant execute on function kredit_sakerstall_start(integer, integer, integer) to service_role;
grant execute on function kredit_lagg_till_kop(integer, text, integer, integer, integer, text) to service_role;
grant execute on function kredit_las_upp(uuid, uuid, integer, text) to service_role;
grant execute on function kredit_forfall() to service_role;
grant execute on function kredit_skuld() to service_role;
