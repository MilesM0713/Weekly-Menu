-- Run once in the SQL Editor of a dedicated Supabase project.
begin;
create table if not exists public.menu_state(
 owner uuid primary key references auth.users(id) on delete cascade,
 revision bigint not null default 0, operation uuid, updated_at timestamptz not null default now(),
 body jsonb not null default '{}', tombstones jsonb not null default '{}'
);
alter table public.menu_state enable row level security;
revoke all on public.menu_state from anon, authenticated;
grant select on public.menu_state to authenticated;
drop policy if exists menu_read on public.menu_state;
create policy menu_read on public.menu_state for select to authenticated using(owner=(select auth.uid()));

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('menu-photos','menu-photos',false,512000,array['image/webp','image/jpeg'])
on conflict(id) do update set public=false,file_size_limit=512000,allowed_mime_types=excluded.allowed_mime_types;

create or replace function public.menu_commit(expected bigint, request_id uuid, snapshot jsonb)
returns bigint language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); old public.menu_state; collection text; r jsonb; marker jsonb;
begin
 if u is null then raise exception 'login required'; end if;
 perform pg_advisory_xact_lock(hashtextextended(u::text,42));
 insert into public.menu_state(owner) values(u) on conflict do nothing;
 select * into old from public.menu_state where owner=u for update;
 if old.operation=request_id then return old.revision; end if;
 if old.revision<>expected then raise exception 'revision conflict'; end if;
 marker:=old.tombstones;
 foreach collection in array array['recipes','mealPlans','cookingRecords','categories','settings'] loop
 if jsonb_typeof(snapshot->collection) is distinct from 'array' then raise exception 'invalid snapshot'; end if;
 for r in select value from jsonb_array_elements(old.body->collection) loop
 if not exists(select from jsonb_array_elements(snapshot->collection) n where n->>'id'=r->>'id') then
 marker:=marker||jsonb_build_object(collection||'/'||(r->>'id'),old.revision+1); end if;
 end loop;
 end loop;
 for r in select value->'image' from jsonb_array_elements(snapshot->'recipes') where value ? 'image' loop
 if split_part(r->>'path','/',1) is distinct from u::text or not exists(select from storage.objects where bucket_id='menu-photos' and name=r->>'path') then raise exception 'missing private image'; end if;
 end loop;
 update public.menu_state set revision=old.revision+1, operation=request_id,body=snapshot,tombstones=marker,updated_at=clock_timestamp() where owner=u;
 return old.revision+1;
end $$;
revoke all on function public.menu_commit(bigint,uuid,jsonb) from public,anon;
grant execute on function public.menu_commit(bigint,uuid,jsonb) to authenticated;

create or replace function public.menu_unreferenced(object_name text)
returns boolean language plpgsql volatile security invoker set search_path='' as $$
begin
 if split_part(object_name,'/',1) is distinct from auth.uid()::text then return false; end if;
 perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,42));
 return not exists(select from public.menu_state s,jsonb_array_elements(s.body->'recipes') r where owner=auth.uid() and r->'image'->>'path'=object_name);
end $$;
revoke all on function public.menu_unreferenced(text) from public,anon;
grant execute on function public.menu_unreferenced(text) to authenticated;

drop policy if exists menu_photo_read on storage.objects;
drop policy if exists menu_photo_add on storage.objects;
drop policy if exists menu_photo_remove on storage.objects;
create policy menu_photo_read on storage.objects for select to authenticated using(bucket_id='menu-photos' and (storage.foldername(name))[1]=(select auth.uid())::text);
create policy menu_photo_add on storage.objects for insert to authenticated with check(bucket_id='menu-photos' and (storage.foldername(name))[1]=(select auth.uid())::text and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f]{64}\.(webp|jpg)$');
create policy menu_photo_remove on storage.objects for delete to authenticated using(bucket_id='menu-photos' and public.menu_unreferenced(name));
commit;

