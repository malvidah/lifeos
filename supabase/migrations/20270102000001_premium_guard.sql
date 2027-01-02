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

-- These ran with the owner's rights and took any user id, so anyone who knew an id could write to that person's rows, signed in or not.
-- Run as whoever calls them, the tables' own "owner only" rules apply.
do $$ declare f regprocedure; begin
  for f in select oid::regprocedure from pg_proc where pronamespace = 'public'::regnamespace
    and proname in ('merge_user_settings', 'batch_replace_tasks', 'batch_replace_meal_items', 'batch_replace_workouts', 'batch_replace_journal_blocks') loop
    execute format('alter function %s security invoker', f);
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;
