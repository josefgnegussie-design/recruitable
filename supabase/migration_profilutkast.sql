-- Profilutkast medan kontoansökan granskas.
--
-- Den som väntar på granskning kan börja fylla i profilen direkt. Utkastet
-- ligger på ansökan (company_admins) och inte på bolaget: ett nytt bolag finns
-- inte förrän ansökan godkänts, och ett befintligt bolags publika profil ska
-- inte ändras av någon som ännu inte är godkänd. Vid godkännandet skrivs
-- utkastet till bolaget och töms (app/api/admin/kontoansokan/route.js).
--
-- Kolumnen skrivs bara av servern med service role (app/api/profil/utkast),
-- så ingen ny RLS-regel för tabellen behövs.

alter table company_admins add column if not exists profil_utkast jsonb;

-- Bilder till utkastet laddas upp under utkast/<user_id>/ i company-media.
-- Bara den egna mappen, och bara för den som har en ansökan som väntar.
-- Läsning är redan publik för hela bucketen.
create policy "Sökande kan ladda upp bilder till sitt utkast"
  on storage.objects for insert
  with check (
    bucket_id = 'company-media'
    and (storage.foldername(name))[1] = 'utkast'
    and (storage.foldername(name))[2] = auth.uid()::text
    and exists (
      select 1 from company_admins
      where company_admins.user_id = auth.uid()
        and company_admins.verified = false
    )
  );

create policy "Sökande kan rama om bilder i sitt utkast"
  on storage.objects for update
  using (
    bucket_id = 'company-media'
    and (storage.foldername(name))[1] = 'utkast'
    and (storage.foldername(name))[2] = auth.uid()::text
  );

create policy "Sökande kan radera bilder i sitt utkast"
  on storage.objects for delete
  using (
    bucket_id = 'company-media'
    and (storage.foldername(name))[1] = 'utkast'
    and (storage.foldername(name))[2] = auth.uid()::text
  );
