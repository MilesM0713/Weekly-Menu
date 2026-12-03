import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import { it, expect } from "vitest";
it("PostgreSQL 执行初始化脚本，并验证两个角色的账号和图片隔离", async () => {
  const pg = new PGlite();
  try {
    await pg.exec(`create role anon;create role authenticated;create schema auth;create schema storage;
 create table auth.users(id uuid primary key);
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
 create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
 create table storage.objects(bucket_id text,name text);alter table storage.objects enable row level security;
 create function storage.foldername(text) returns text[] language sql immutable as $$select string_to_array($1,'/')$$;
 grant usage on schema storage,auth to authenticated;grant select,insert,delete on storage.objects to authenticated;`);
    const sql = await readFile("supabase/init.sql", "utf8");
    await pg.exec(sql);
    await pg.exec(sql);
    const a = crypto.randomUUID(),
      b = crypto.randomUUID(),
      id = crypto.randomUUID(),
      path = a + "/" + id + "/" + "a".repeat(64) + ".webp";
    await pg.query("insert into auth.users values($1),($2)", [a, b]);
    await pg.exec("set role authenticated");
    const login = async (user: string) =>
      pg.query("select set_config('test.uid',$1,false)", [user]);
    await login(a);
    await pg.query("insert into storage.objects values('menu-photos',$1)", [
      path,
    ]);
    const body = {
      recipes: [{ id, image: { path } }],
      categories: [],
      settings: [],
      mealPlans: [],
      cookingRecords: [],
    };
    const request = crypto.randomUUID();
    const commit = (version: number, op: string, snapshot: unknown) =>
      pg.query("select public.menu_commit($1,$2,$3::jsonb) as version", [
        version,
        op,
        JSON.stringify(snapshot),
      ]);
    await commit(0, request, body);
    await commit(0, request, body);
    await expect(commit(0, crypto.randomUUID(), body)).rejects.toThrow(
      "revision conflict",
    );
    expect(
      (await pg.query("delete from storage.objects returning name")).rows,
    ).toHaveLength(0);
    await login(b);
    expect(
      (await pg.query("select * from public.menu_state")).rows,
    ).toHaveLength(0);
    expect((await pg.query("select * from storage.objects")).rows).toHaveLength(
      0,
    );
    await expect(
      pg.query("insert into storage.objects values('menu-photos',$1)", [path]),
    ).rejects.toThrow();
    await login(a);
    await commit(1, crypto.randomUUID(), { ...body, recipes: [] });
    expect(
      (await pg.query("select tombstones from public.menu_state")).rows[0],
    ).toEqual({ tombstones: { ["recipes/" + id]: 2 } });
    expect(
      (await pg.query("delete from storage.objects returning name")).rows,
    ).toHaveLength(1);
    const previous = (await pg.query("select * from public.menu_state")).rows;
    const migration = await readFile(
      "supabase/migrations/1.2.0-pantry.sql",
      "utf8",
    );
    await pg.exec("reset role");
    await pg.exec(migration);
    await pg.exec(migration);
    await pg.exec("set role authenticated");
    await login(a);
    expect((await pg.query("select * from public.menu_state")).rows).toEqual(
      previous,
    );
    const foodId = crypto.randomUUID(),
      foodPath = a + "/foods/" + foodId + "/" + "b".repeat(64) + ".webp";
    await pg.query("insert into storage.objects values('menu-photos',$1)", [
      foodPath,
    ]);
    const snapshot = {
      ...body,
      recipes: [],
      foods: [{ id: foodId, image: { path: foodPath } }],
      batches: [],
      moves: [],
      shopping: [],
      labels: [],
      links: [],
    };
    await pg.query("select public.menu_commit_v12(2,$1,$2::jsonb)", [
      crypto.randomUUID(),
      JSON.stringify(snapshot),
    ]);
    expect(
      (await pg.query("delete from storage.objects returning name")).rows,
    ).toHaveLength(0);
    await expect(
      commit(3, crypto.randomUUID(), { ...body, recipes: [] }),
    ).rejects.toThrow("V1.2 client required");
    expect(
      (await pg.query("select revision from public.menu_state")).rows[0]
        .revision,
    ).toEqual(3);
    await login(b);
    expect(
      (await pg.query("select * from public.menu_state")).rows,
    ).toHaveLength(0);
    expect((await pg.query("select * from storage.objects")).rows).toHaveLength(
      0,
    );
  } finally {
    await pg.close();
  }
}, 60000);
