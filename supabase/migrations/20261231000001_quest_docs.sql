-- Quest: one row per habit, task, goal or journal day. Classic Day Lab tables are untouched.
create table if not exists public.quest_docs (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind text not null check (kind in ('habits','tasks','goals','health','journal','meta')),
  id text not null check (length(id) between 1 and 80),
  data jsonb not null check (octet_length(data::text) < 1000000),
  updated_at timestamptz not null default now(),
  primary key (user_id, kind, id)
);
alter table public.quest_docs enable row level security;
create policy "quest_docs: owner only" on public.quest_docs for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
revoke all on public.quest_docs from anon;
grant select, insert, update, delete on public.quest_docs to authenticated;
grant all on public.quest_docs to service_role;

-- Private photo storage, one folder per person
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('quest-photos', 'quest-photos', false, 10485760, array['image/jpeg','image/png','image/gif','image/webp'])
on conflict (id) do nothing;
create policy "quest photos: read own" on storage.objects for select to authenticated
  using (bucket_id = 'quest-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "quest photos: add own" on storage.objects for insert to authenticated
  with check (bucket_id = 'quest-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "quest photos: delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'quest-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
