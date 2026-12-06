-- Körd mot produktion 2026-12-06 (869 bolag). Sparad här som dokumentation och för att kunna ångras.
-- Härleder yrkesområde för aktiva bolag som saknar det, ur bolagsnamn, verksamhetsbeskrivning
-- och tjänsten Search/Interim. Bara starka signaler: områdesordet ska stå i bolagsnamnet eller
-- nära ett bemannings- eller rekryteringsord i samma mening. Alla träffar markeras
-- klassificering_harledd = true, så att de aldrig räknas som själv angivna i rangordningen
-- (lib/rangordning.js).
--
-- Steg 1 sparar en säkerhetskopia, steg 2 skriver. Ångra längst ner.

-- Steg 1
create table if not exists public._kopia_yrkesomraden_20261206 as
select id, focus, klassificering_harledd from companies
where retired_at is null and merged_into is null and coalesce(cardinality(focus),0)=0;
alter table public._kopia_yrkesomraden_20261206 enable row level security;

-- Steg 2
with
regler(omrade, ord) as (values
 ('Hälso- och sjukvård', '(sjukvård|hälso- och|vårdbemanning|vårdpersonal|vårdgivare|\mvård\M|\mvården\M|vård och omsorg|läkar|sjukskötersk|sköterska|tandvård|tandläk|tandsköterska|barnmorsk|fysioterap|sjukgymnast|\mpsykolog|medicinsk|\mhealth|healthcare|\mmedical|ambulans|röntgen|apotekare|biomedicinsk|narkos|\mvårdcentral|\mklinik)'),
 ('Omsorg och socialt arbete', '(omsorg|hemtjänst|personlig assist|personliga assist|assistans|socialt arbete|socionom|socialsekreterar|socialtjänst|\mhvb\M|behandlingsassist|boendestöd|\mlss\M|stödboende|familjehem|kontaktfamilj|biståndshandläggar|kurator|äldreboende|\mcare\M|undersköterska)'),
 ('IT', '(\mit\M|\mit-|datakonsult|mjukvar|systemutveckl|programmer|utvecklare|software|\mtech\M|\mtech[a-z]*\M|devops|\mcloud|it-konsult|informationsteknik|\mdatorer|datasystem|datateknik|systemkonsult|\mdev\M|\mcode|\mcyber)'),
 ('Bygg och anläggning', '(\mbygg|byggnads|byggentrepren|anläggningsarbet|\manläggning|snickar|snickeri|\mmurar|murning|betong|ställning|måleri|\mmålare|takläggn|plattsätt|kakel|rivning|markarbete|\mvvs|rörläggn|rörmok|plåtslag|golvlägg|bergarbete|schakt|\mtak\M|construction)'),
 ('El, installation och underhåll', '(\mel\M|\mel-|elinstallation|elektriker|elteknik|elarbete|elentrepren|eltjänst|installation|underhåll|fastighetsskötsel|fastighetsservice|\mmekanik|mekaniker|reparation|fordonsservice|bilverkstad|drifttekni|vaktmästar|\mkyl|värmepump|automation|maintenance|\mservice av fordon)'),
 ('Industri och tillverkning', '(industri|tillverkning|produktionspersonal|produktionsbemanning|verkstad|svets|\mcnc|maskinoperat|processoperat|\moperatör|montör|lackering|fabrik|\msmide|gjuteri|sågverk|manufactur|\mindustrial|\mmontering)'),
 ('Lager, logistik och transport', '(logistik|logistic|\mlager\M|\mlagret|lagerhåll|lagerarbet|lagerpersonal|lagerlogistik|lagerverksamhet|transport|åkeri|\mfrakt|\mgods|godstrafik|spedition|chaufför|chauffeur|lastbil|\mtruck|terminal|\mflytt|\mbud\M|budfirma|budtjänst|\mtaxi|\mbuss|sjöfart|shipping|\mhamn|stuveri|luftfart|\mflyg|\mtåg\M|tågbransch|järnväg|\mkurir|\mdelivery|\mtrafik|\mförare)'),
 ('Ekonomi och finans', '(ekonomi\M|ekonomitjänst|ekonomiadministr|ekonomifunktion|ekonomer|ekonom\M|redovisning|bokföring|\mlön\M|lönead|löneadm|revision|revisor|controller|\mfinans\M|finansfunktion|accounting|finance|\mredovis|bokslut|\mbank\M|bankverksamhet|försäkring|inkasso|\meconomy|fastighetsekonom)'),
 ('Administration och kontor', '(kontorspersonal|kontorstjänst|kontorsadmin|sekreterar|receptionist|telefonist|\mtolk|tolkförmedl|översättning|översättare|backoffice|administratör|kontorsservice|\moffice\M)'),
 ('HR och personal', '(\mhr\M|\mhr-|human resource|personaladministr|personalvetar|hr-konsult|hr-tjänst|hr-frågor|personalfrågor)'),
 ('Chefer och ledning', '(chefsrekryter|ledarrekryter|executive|interimschef|interim management|ledande befattning|\mchefer\M|chefstillsättning|styrelserekryter|\mledarskap|ledningsgrupp|chefsförsörjning)'),
 ('Teknik och ingenjörer', '(ingenjör|engineering|engineer|teknisk konsult|tekniska konsult|teknikkonsult|konstruktör|\mkonstruktion|projektering|arkitekt|\mcad\M|beräkning|\mlantmät|\mteknik\M|\mtechnical|\mmiljökonsult)'),
 ('Försäljning och kundtjänst', '(säljare|\msälj|telemarketing|telefonförsälj|kundtjänst|kundservice|callcenter|call center|\msales\M|\mevent|butiksdemonstr|fältsälj|kundsupport|\mcontact center)'),
 ('Handel och butik', '(detaljhandel|\mbutik|\mretail|dagligvaru|merchandis|varupåfyll|kassapersonal|\mhandel och butik)'),
 ('Hotell, restaurang och storkök', '(restaurang|\mhotell|storkök|storhushåll|\mkock|servitör|catering|\mkrog|\mcafé|\mkafé|\mköks|\mdiskare|\mstäd|lokalvård|\mhotel|restaurant|hospitality|bageri|\mhoreca)'),
 ('Skola och förskola', '(förskol|\mskola\M|\mskolor|\mskolan|skolverksamhet|\mlärare|\mlärar|pedagog|elevassist|fritidspedagog|barnskötar|\mvikarie|skolvikari|\mteacher|\meducation|\mtutor)'),
 ('Juridik', '(juridik|\mjurist|advokat|\mlegal\M|paralegal|juridisk)')
),
bolag as (
  select id, name, focus, coalesce(verksamhetsbeskrivning,'') || '. ' || coalesce(description,'') as text, services
  from companies where retired_at is null and merged_into is null and coalesce(cardinality(focus),0)=0
),
klausul as (
  select b.id, k from bolag b, regexp_split_to_table(b.text, '[.;]') k
  where k ~* '(bemann|rekryt|personaluthyrning|uthyrning av (personal|konsult|arbetskraft)|hyra ut personal|hyr ut personal|arbetskraft|tillhandahåll[a-z]* (av )?personal|staffing|recruit)'
),
traff as (
  select b.id, r.omrade, 'namn' kalla from bolag b join regler r on b.name ~* r.ord
  union
  select k.id, r.omrade, 'text_stark' from klausul k join regler r on (k.k ~* ('(bemann|rekryt|personaluthyrning|uthyrning av (personal|konsult|arbetskraft)|hyra ut personal|hyr ut personal|arbetskraft|tillhandahåll[a-z]* (av )?personal|staffing|recruit).{0,60}' || r.ord) or k.k ~* (r.ord || '.{0,25}(bemann|rekryt|personaluthyrning|uthyrning av (personal|konsult|arbetskraft)|hyra ut personal|hyr ut personal|arbetskraft|tillhandahåll[a-z]* (av )?personal|staffing|recruit)'))
  union
  select id, 'Chefer och ledning', 'tjanst' from bolag where services && array['Search','Interim']
)
, forslag as (select id, array_agg(distinct omrade order by omrade) omraden from traff group by id)
update companies c
   set focus = f.omraden, klassificering_harledd = true
  from forslag f
 where c.id = f.id and coalesce(cardinality(c.focus),0)=0
returning c.id;

-- Ångra
-- update companies c set focus = k.focus, klassificering_harledd = k.klassificering_harledd
--   from public._kopia_yrkesomraden_20261206 k where c.id = k.id;
