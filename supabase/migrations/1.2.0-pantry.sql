-- Incremental migration for an existing Weekly Menu V1.1 project.
-- No backfill or UPDATE of existing users. Execute only after verified backups.
begin;
create or replace function public.menu_guard_v12() returns trigger language plpgsql set search_path='' as $$
begin
 if old.body ? 'foods' and not(new.body ?& array['foods','batches','moves','links','shopping','labels']) then
 raise exception 'Weekly Menu V1.2 client required'; end if;
 return new;
end $$;
create or replace trigger menu_guard_v12 before update of body on public.menu_state
for each row execute function public.menu_guard_v12();

create or replace function public.menu_commit_v12(expected bigint, request_id uuid, snapshot jsonb)
returns bigint language plpgsql security definer set search_path='' as $$
declare field text; f jsonb; u uuid:=auth.uid();
begin
 if u is null then raise exception 'login required'; end if;
 perform pg_advisory_xact_lock(hashtextextended(u::text,42));
 foreach field in array array['foods','batches','moves','links','shopping','labels'] loop
 if jsonb_typeof(snapshot->field) is distinct from 'array' then raise exception 'invalid pantry'; end if;
 end loop;
 if exists(select from jsonb_array_elements(snapshot->'moves') m group by m->>'batchId' having sum((m->>'delta')::numeric)<0) then raise exception 'negative inventory';end if;
 for f in select value from jsonb_array_elements(snapshot->'foods') where value ? 'image' loop
 if split_part(f->'image'->>'path','/',1) is distinct from u::text or split_part(f->'image'->>'path','/',2) is distinct from 'foods' or split_part(f->'image'->>'path','/',3) is distinct from f->>'id' or not exists(select from storage.objects where bucket_id='menu-photos' and name=f->'image'->>'path') then raise exception 'missing ingredient image';end if;
 end loop;
 return public.menu_commit(expected,request_id,snapshot);
end $$;
revoke all on function public.menu_commit_v12(bigint,uuid,jsonb) from public,anon;
grant execute on function public.menu_commit_v12(bigint,uuid,jsonb) to authenticated;
create or replace function public.menu_unreferenced(object_name text)
returns boolean language plpgsql volatile security invoker set search_path='' as $$
begin
 if split_part(object_name,'/',1) is distinct from auth.uid()::text then return false; end if;
 perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,42));
 return not exists(select from public.menu_state s, jsonb_array_elements(coalesce(s.body->'recipes','[]'::jsonb)||coalesce(s.body->'foods','[]'::jsonb)) r where owner=auth.uid() and r->'image'->>'path'=object_name);
end $$;
do $$begin
 if not exists(select from pg_policies where schemaname='storage' and tablename='objects' and policyname='menu_food_photo_add') then
 create policy menu_food_photo_add on storage.objects for insert to authenticated with check(bucket_id='menu-photos' and (storage.foldername(name))[1]=(select auth.uid())::text and name ~ '^[0-9a-f-]{36}/foods/[0-9a-f-]{36}/[0-9a-f]{64}\.(webp|jpg)$');end if;
end $$;
commit;
