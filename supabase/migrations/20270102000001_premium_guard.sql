-- Premium stays where it has always been, in user_settings.data.premium. But that row belongs to the person, who can edit it,
-- so anyone signed in could give themselves premium. From now on only the server (Stripe's webhook and checkout) can change that one key.
create or replace function public.keep_premium() returns trigger language plpgsql set search_path = '' as $$
declare was jsonb := case when tg_op = 'UPDATE' then old.data->'premium' end;
begin
  -- asked through the API as a person (the role in the request, since merge_user_settings runs as its owner)
  if coalesce(auth.role(), 'service_role') <> 'service_role' then
    if was is null then new.data := new.data - 'premium';
    else new.data := jsonb_set(coalesce(new.data, '{}'::jsonb), '{premium}', was); end if;
  end if;
  return new;
end $$;
drop trigger if exists keep_premium on public.user_settings;
create trigger keep_premium before insert or update on public.user_settings for each row execute function public.keep_premium();

-- Adding photos needs premium. Seeing and deleting your own never does, so nobody loses a photo when a plan ends.
drop policy if exists "quest photos: add own" on storage.objects;
create policy "quest photos: add own" on storage.objects for insert to authenticated
  with check (bucket_id = 'quest-photos' and (storage.foldername(name))[1] = (select auth.uid())::text
    and exists (select 1 from public.user_settings s where s.user_id = (select auth.uid()) and s.data->'premium'->>'active' = 'true'));

-- This runs with the owner's rights and took anyone's id, so any signed-in person could write to someone else's settings.
create or replace function public.merge_user_settings(p_user_id uuid, p_patch jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_merged jsonb;
begin
  if coalesce(auth.role(), 'service_role') <> 'service_role' and p_user_id is distinct from auth.uid() then raise exception 'not allowed' using errcode = '42501'; end if;
  insert into public.user_settings (user_id, data) values (p_user_id, p_patch)
  on conflict (user_id) do update set data = public.user_settings.data || p_patch
  returning data into v_merged;
  return v_merged;
end $$;
revoke execute on function public.merge_user_settings(uuid, jsonb) from public, anon;
grant execute on function public.merge_user_settings(uuid, jsonb) to authenticated, service_role;
