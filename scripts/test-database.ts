import { PGlite } from "@electric-sql/pglite";
import { readFile, readdir } from "node:fs/promises";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
const db = new PGlite();
await db.exec(
  `create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create table auth.users(id uuid primary key,email text,encrypted_password text);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;`,
);
for (const f of (await readdir("supabase/migrations"))
  .filter((f) => f.endsWith(".sql"))
  .sort())
  await db.exec(await readFile("supabase/migrations/" + f, "utf8"));
await db.exec(await readFile("supabase/seed.sql", "utf8"));
const admin = randomUUID(),
  sales = randomUUID(),
  trips = randomUUID();
const w = "10000000-0000-4000-8000-000000000001";
for (const [id, name, role, priv] of [
  [admin, "Admin", "admin", { sales: "edit", trips: "edit", finance: "edit" }],
  [sales, "Sales", "member", { sales: "edit", trips: "view", finance: "none" }],
  [trips, "Trips", "member", { sales: "none", trips: "edit", finance: "view" }],
] as const) {
  await db.query("insert into auth.users(id,email) values($1,$2)", [
    id,
    name + "@example.test",
  ]);
  await db.query(
    "insert into public.memberships(id,workspace_id,name,email,role,status,privileges) values($1,$2,$3,$4,$5,$6,$7)",
    [id, w, name, name + "@example.test", role, "active", JSON.stringify(priv)],
  );
}
async function asUser(id: string) {
  await db.exec("reset role");
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
  await db.exec("set role authenticated");
}
async function cmd(
  action: string,
  data: Record<string, unknown> = {},
  id?: string,
  version?: number,
) {
  if (
    version === undefined &&
    id &&
    ["update_person", "deactivate"].includes(action)
  ) {
    const current = await db.query<{ version: number }>(
      "select version from public.memberships where id=$1",
      [id],
    );
    version = current.rows[0]?.version;
  }
  if (
    ["create_transaction", "edit_transaction"].includes(action) &&
    data.title === undefined &&
    typeof data.description === "string"
  )
    data = { ...data, title: data.description };
  const r = await db.query<{ id: string }>(
    "select public.app_command($1::jsonb) id",
    [JSON.stringify({ action, data, id, version })],
  );
  return r.rows[0].id;
}
async function snapshot(view: string, filters = {}, id?: string) {
  const r = await db.query<{ s: any }>(
    "select public.app_snapshot($1,$2::jsonb,$3::uuid) s",
    [view, JSON.stringify(filters), id || null],
  );
  return r.rows[0].s;
}
let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  await fn();
  passed++;
  console.log("PASS " + name);
}
await asUser(admin);
await test("help is public by default; secret requires active membership regardless of privileges", async () => {
  const access = async () =>
    (
      await db.query<{ a: { public: boolean; allowed: boolean } }>(
        "select public.help_access() a",
      )
    ).rows[0].a;
  const config = (await snapshot("configuration")).helpSettings;
  assert.deepEqual(config, { public: true, version: 1 });
  await db.exec("reset role; set role anon");
  await db.query("select set_config('request.jwt.claim.sub','',false)");
  assert.deepEqual(await access(), { public: true, allowed: true });
  await assert.rejects(db.query("select * from public.workspaces"));
  await assert.rejects(
    db.query("select private.snapshot_before_help('configuration','{}',null)"),
  );
  await asUser(sales);
  await assert.rejects(
    cmd("save_help_access", { public: false }, undefined, 1),
  );
  await asUser(admin);
  await assert.rejects(
    cmd("save_help_access", { public: "false" }, undefined, 1),
  );
  await cmd("save_help_access", { public: false }, undefined, 1);
  await assert.rejects(cmd("save_help_access", { public: true }, undefined, 1));
  await db.exec("reset role;set role anon");
  await db.query("select set_config('request.jwt.claim.sub','',false)");
  assert.deepEqual(await access(), { public: false, allowed: false });
  const unprivileged = randomUUID(),
    outsider = randomUUID();
  await db.exec("reset role");
  await db.query(
    "insert into auth.users(id,email) values($1,'help-member@example.test'),($2,'help-outsider@example.test')",
    [unprivileged, outsider],
  );
  await db.query(
    "insert into public.memberships(id,workspace_id,name,email,role,status,privileges) values($1,$2,'Help member','help-member@example.test','member','active',$3)",
    [
      unprivileged,
      w,
      JSON.stringify({
        sales: "none",
        trips: "none",
        finance: "none",
        docs: "none",
      }),
    ],
  );
  await asUser(unprivileged);
  assert.equal((await access()).allowed, true);
  await assert.rejects(snapshot("configuration"));
  await assert.rejects(cmd("save_help_access", { public: true }, undefined, 2));
  await asUser(outsider);
  assert.equal((await access()).allowed, false);
  for (const status of ["invited", "deactivated"]) {
    await db.exec("reset role");
    await db.query("update public.memberships set status=$2 where id=$1", [
      unprivileged,
      status,
    ]);
    await asUser(unprivileged);
    assert.equal((await access()).allowed, false);
  }
  await asUser(admin);
  await cmd("save_help_access", { public: true }, undefined, 2);
  await db.exec("reset role");
  await db.query("delete from public.memberships where id=$1", [unprivileged]);
  await db.query("delete from auth.users where id in ($1,$2)", [
    unprivileged,
    outsider,
  ]);
  await asUser(admin);
});
const leadData = {
  kind: "lead",
  client: "Sekolah Nusantara",
  name: "Bandung study tour",
  pic: sales,
  people: [sales],
  stage: "Drafts",
  start: "",
  end: "",
  guests: 30,
  quote: "15000000",
  trip_type: "Educational",
  client_type: "School",
};
let lead = "",
  trip = "",
  task = "";
await test("create lead and integrated task", async () => {
  lead = await cmd("create_journey", leadData);
  task = await cmd("create_task", {
    title: "Follow up",
    context: "lead",
    parent: lead,
    assignee: sales,
    due: "2026-10-14",
  });
  assert.equal((await snapshot("sales", {}, lead)).tasks[0].id, task);
});
await test("direct anonymous and member Finance denial", async () => {
  await asUser(sales);
  await assert.rejects(snapshot("finance"));
  const rows = await db.query("select * from public.transactions");
  assert.equal(rows.rows.length, 0);
  await assert.rejects(cmd("create_transaction", {}));
  await assert.rejects(db.query("update public.memberships set role='admin'"));
  await db.exec("reset role;set role anon");
  await assert.rejects(db.query("select * from public.journeys"));
  await asUser(admin);
});
await test("conversion rollback on ineligible assignee", async () => {
  await db.exec("reset role");
  await db.query(
    'update public.memberships set privileges=privileges||\'{"trips":"none"}\'::jsonb where id=$1',
    [sales],
  );
  await asUser(admin);
  await assert.rejects(
    cmd(
      "convert",
      {
        ...leadData,
        name: "Bandung Tour",
        start: "2026-10-20",
        end: "2026-10-22",
        people: [admin],
        pic: admin,
      },
      lead,
      1,
    ),
  );
  assert.equal(
    (await snapshot("sales", {}, lead)).journeys[0].lifecycle,
    "active",
  );
  assert.equal((await snapshot("trips")).count, 0);
});
await test("atomic conversion preserves task ID and idempotent source", async () => {
  trip = await cmd(
    "convert",
    {
      name: "Bandung Tour",
      start: "2026-10-20",
      end: "2026-10-22",
      people: [admin],
      pic: admin,
      assignments: { [task]: admin },
    },
    lead,
    1,
  );
  assert.equal((await snapshot("trips", {}, trip)).tasks[0].id, task);
  assert.equal(
    (await snapshot("sales", {}, lead)).journeys[0].lifecycle,
    "converted",
  );
  assert.equal(await cmd("convert", {}, lead, 1), trip);
});
await test("optimistic conflict and constrained task status", async () => {
  await cmd("task_status", { status: "Doing", title: "FORGED" }, task, 2);
  await assert.rejects(cmd("task_status", { status: "Done" }, task, 2));
  assert.equal((await snapshot("home")).tasks[0].title, "Follow up");
});
await test("view-only Trips excludes Finance response and denies write", async () => {
  await asUser(trips);
  const s = await snapshot("trips", {}, trip);
  assert.equal(s.transactions.length, 0);
  await assert.rejects(cmd("create_transaction", {}));
  await asUser(admin);
});
let deposit = "",
  expense = "",
  general = "";
await test("exact PRD cash example and idempotency", async () => {
  const key = randomUUID();
  const d = {
    date: "2026-09-15",
    direction: "in",
    amount: "10000000",
    category: "in-0",
    trip,
    description: "Deposit",
    idempotency_key: key,
  };
  deposit = await cmd("create_transaction", d);
  assert.equal(await cmd("create_transaction", d), deposit);
  await assert.rejects(cmd("create_transaction", { ...d, amount: "11000000" }));
  expense = await cmd("create_transaction", {
    date: "2026-10-01",
    direction: "out",
    amount: "6000000",
    category: "out-1",
    trip,
    description: "Hotel",
    idempotency_key: randomUUID(),
  });
  general = await cmd("create_transaction", {
    date: "2026-10-01",
    direction: "out",
    amount: "1000000",
    category: "out-6",
    trip: null,
    description: "Overhead",
    idempotency_key: randomUUID(),
  });
  assert.equal((await snapshot("trips", {}, trip)).totals.net, "4000000");
  assert.equal(
    (await snapshot("finance", { from: "2026-10-01", to: "2026-10-31" })).totals
      .net,
    "-7000000",
  );
  assert.equal((await snapshot("finance")).totals.net, "3000000");
});
await test("reject excess decimals, locale, future, direction mismatch and foreign context", async () => {
  for (const amount of [
    "1.555",
    "1,5",
    "1e3",
    "-1",
    "0",
    "9223372036854775808",
  ])
    await assert.rejects(
      cmd("create_transaction", {
        date: "2026-09-15",
        direction: "in",
        amount,
        category: "in-0",
        trip: null,
        description: "Bad",
        idempotency_key: randomUUID(),
      }),
    );
  await assert.rejects(
    cmd("create_transaction", {
      date: "2099-01-01",
      direction: "in",
      amount: "10",
      category: "in-0",
      description: "Bad",
      idempotency_key: randomUUID(),
    }),
  );
  await assert.rejects(
    cmd("create_transaction", {
      date: "2026-09-15",
      direction: "out",
      amount: "10",
      category: "in-0",
      description: "Bad",
      idempotency_key: randomUUID(),
    }),
  );
  await assert.rejects(
    cmd("create_transaction", {
      date: "2026-09-15",
      direction: "in",
      amount: "10",
      category: "in-0",
      trip: lead,
      description: "Bad",
      idempotency_key: randomUUID(),
    }),
  );
});
await test("void is final and audit atomic", async () => {
  await assert.rejects(cmd("void_transaction", { reason: "" }, general, 1));
  await cmd("void_transaction", { reason: "Duplicate" }, general, 1);
  assert.equal((await snapshot("finance")).totals.net, "4000000");
  await assert.rejects(
    cmd("edit_transaction", { reason: "Restore" }, general, 2),
  );
  await db.exec("reset role");
  const r = await db.query(
    "select metadata from private.audit_events where action='void_transaction'",
  );
  assert.equal(r.rows.length, 1);
  await asUser(admin);
});
await test("export follows Finance view privilege and cannot spoof actor", async () => {
  await asUser(trips);
  assert.ok((await db.query("select public.app_export('{}')")).rows.length);
  await asUser(admin);
  const r = await db.query<{ rows: any[] }>(
    "select public.app_export('{}') rows",
  );
  assert.equal(r.rows[0].rows.length, 3);
});
await test("invitation beyond three users succeeds; last admin remains protected", async () => {
  const fourth = await cmd("invite", {
    email: "fourth@example.test",
    name: "Fourth",
  });
  const fifth = await cmd("invite", {
    email: "fifth@example.test",
    name: "Fifth",
  });
  assert.ok(fourth && fifth);
  await cmd("revoke_invite", {}, fourth);
  await cmd("revoke_invite", {}, fifth);
  await assert.rejects(cmd("deactivate", {}, admin));
});
await test("revocation effective on existing session", async () => {
  await cmd(
    "update_person",
    { privileges: { sales: "none", trips: "none", finance: "none" } },
    trips,
  );
  await asUser(trips);
  await assert.rejects(snapshot("trips"));
  await assert.rejects(snapshot("finance"));
  await asUser(admin);
  await cmd("deactivate", {}, trips);
  await asUser(trips);
  await assert.rejects(snapshot("home"));
});
await test("Trips-only response never carries Finance or related aggregates", async () => {
  await asUser(admin);
  await cmd(
    "update_person",
    { privileges: { sales: "edit", trips: "view", finance: "none" } },
    sales,
  );
  await asUser(sales);
  const s = await snapshot("trips", {}, trip);
  assert.equal(s.transactions.length, 0);
  assert.equal(s.categories.length, 0);
  assert.equal(s.cashRows.length, 0);
  assert.equal(s.totals.net, "0");
  await assert.rejects(cmd("stage", { stage: "Completed" }, trip, 1));
  await assert.rejects(cmd("convert", {}, lead, 2));
  await assert.rejects(db.query("select * from private.audit_events"));
  await asUser(admin);
});
await test("Finance-only projection supplies minimal Trip reference", async () => {
  await cmd(
    "update_person",
    { privileges: { sales: "none", trips: "none", finance: "view" } },
    sales,
  );
  await asUser(sales);
  const s = await snapshot("finance");
  assert.equal(s.journeys[0].name, "Bandung Tour");
  assert.equal(s.journeys[0].notes, undefined);
  assert.equal(s.journeys[0].contacts, undefined);
  assert.equal(s.journeys[0].quote, undefined);
  assert.equal(
    (await db.query("select * from public.journeys")).rows.length,
    0,
  );
  await assert.rejects(
    cmd("void_transaction", { reason: "Forbidden" }, expense, 1),
  );
  await asUser(admin);
});
await test("audit failure rolls back new cash entry", async () => {
  await db.exec(
    `reset role;create function private.fail_audit() returns trigger language plpgsql as $$begin if new.action='create_transaction' then raise exception 'forced audit failure';end if;return new;end$$;create trigger forced_audit_failure before insert on private.audit_events for each row execute function private.fail_audit();`,
  );
  await asUser(admin);
  const before = (await snapshot("finance")).count;
  await assert.rejects(
    cmd("create_transaction", {
      date: "2026-09-01",
      direction: "in",
      amount: "100",
      category: "in-0",
      description: "Rollback",
      idempotency_key: randomUUID(),
    }),
  );
  assert.equal((await snapshot("finance")).count, before);
  await db.exec(
    "reset role;drop trigger forced_audit_failure on private.audit_events;drop function private.fail_audit();",
  );
  await asUser(admin);
});
await test("cross-workspace and forged context denied", async () => {
  const other = randomUUID();
  await db.exec("reset role");
  await db.query("insert into public.workspaces values($1,$2,$3)", [
    other,
    "Other",
    "Asia/Jakarta",
  ]);
  await asUser(admin);
  await assert.rejects(
    cmd("create_task", {
      context: "trip",
      parent: trip,
      assignee: randomUUID(),
      title: "Bad",
    }),
  );
  await assert.rejects(
    cmd("create_journey", {
      ...leadData,
      pic: randomUUID(),
      workspace_id: other,
    }),
  );
  const record = await cmd("create_journey", {
    ...leadData,
    pic: admin,
    workspace_id: other,
    created_by: sales,
  });
  await db.exec("reset role");
  const r = await db.query<{ workspace_id: string }>(
    "select workspace_id from public.journeys where id=$1",
    [record],
  );
  assert.equal(r.rows[0].workspace_id, w);
  await asUser(admin);
});
let invited = "",
  generation = "",
  provider = randomUUID();
await test("reserve invitation slot and persist provider failure", async () => {
  invited = await cmd("invite", {
    email: "new@example.test",
    name: "New member",
    privileges: { sales: "none", trips: "view", finance: "none" },
  });
  generation = (await snapshot("people")).invitations.find(
    (i: any) => i.id === invited,
  ).generation;
  await assert.rejects(
    cmd("invite", { email: "new@example.test", name: "Duplicate" }),
  );
  const extra = await cmd("invite", {
    email: "fourth@example.test",
    name: "Fourth",
  });
  await cmd("revoke_invite", {}, extra);
  await db.exec("reset role;set role service_role");
  await db.query("select public.invitation_delivery($1,$2,null,'failed')", [
    invited,
    generation,
  ]);
  await asUser(admin);
  assert.equal(
    (await snapshot("people")).invitations.find((i: any) => i.id === invited)
      .status,
    "failed",
  );
});
await test("revoked/superseded invitation cannot activate through an old Auth session", async () => {
  await cmd("resend_invite", {}, invited);
  const current = (await snapshot("people")).invitations.find(
    (i: any) => i.id === invited,
  ).generation;
  assert.notEqual(current, generation);
  await db.exec("reset role");
  await db.query("insert into auth.users(id,email) values($1,$2)", [
    provider,
    "new@example.test",
  ]);
  await db.exec("set role service_role");
  await assert.rejects(
    db.query("select public.invitation_delivery($1,$2,$3,'sent')", [
      invited,
      generation,
      provider,
    ]),
  );
  await db.query("select public.invitation_delivery($1,$2,$3,'sent')", [
    invited,
    current,
    provider,
  ]);
  generation = current;
  await asUser(provider);
  await assert.rejects(snapshot("home"));
  await assert.rejects(
    db.query("select public.activate_membership($1)", [randomUUID()]),
  );
  await asUser(admin);
  await cmd("revoke_invite", {}, invited);
  await asUser(provider);
  await assert.rejects(
    db.query("select public.check_invitation($1)", [generation]),
  );
  await assert.rejects(
    db.query("select public.activate_membership($1)", [generation]),
  );
  await asUser(admin);
});
await test("valid invitation activates exactly once; provider metadata cannot grant admin", async () => {
  invited = await cmd("invite", {
    email: "new@example.test",
    name: "New member",
    privileges: { sales: "none", trips: "view", finance: "none" },
    role: "admin",
  });
  generation = (await snapshot("people")).invitations.find(
    (i: any) => i.id === invited,
  ).generation;
  await db.exec("reset role;set role service_role");
  await db.query("select public.invitation_delivery($1,$2,$3,'sent')", [
    invited,
    generation,
    provider,
  ]);
  await asUser(provider);
  await db.query("select public.check_invitation($1)", [generation]);
  await assert.rejects(
    db.query("select public.activate_membership($1)", [generation]),
  );
  await db.exec("reset role");
  await db.query(
    "update auth.users set encrypted_password='test-password-hash' where id=$1",
    [provider],
  );
  await asUser(provider);
  await db.query("select public.activate_membership($1)", [generation]);
  assert.equal((await snapshot("home")).user.role, "member");
  await assert.rejects(
    db.query("select public.activate_membership($1)", [generation]),
  );
  await assert.rejects(snapshot("finance"));
  await asUser(admin);
});
await test("expired invitation denied before password activation", async () => {
  await cmd("deactivate", {}, provider);
  const inv = await cmd("invite", {
    email: "expired@example.test",
    name: "Expired",
  });
  const gen = (await snapshot("people")).invitations.find(
    (i: any) => i.id === inv,
  ).generation;
  const authId = randomUUID();
  await db.exec("reset role");
  await db.query("insert into auth.users(id,email) values($1,$2)", [
    authId,
    "expired@example.test",
  ]);
  await db.exec("set role service_role");
  await db.query("select public.invitation_delivery($1,$2,$3,'sent')", [
    inv,
    gen,
    authId,
  ]);
  await db.exec("reset role");
  await db.query(
    "update private.invitations set expires_at=now()-interval '1 day' where id=$1",
    [inv],
  );
  await asUser(authId);
  await assert.rejects(db.query("select public.check_invitation($1)", [gen]));
  await assert.rejects(
    db.query("select public.activate_membership($1)", [gen]),
  );
  await asUser(admin);
});
await test("conversion copies real draft documents without cash entries", async () => {
  const source = await cmd("create_journey", {
    ...leadData,
    pic: admin,
    people: [admin],
  });
  const notes = [
    {
      id: randomUUID(),
      title: "Selected draft",
      body: "Requirements before conversion",
    },
  ];
  const contacts = [
    {
      id: randomUUID(),
      name: "Synthetic PIC",
      role: "PIC",
      organization: "School",
      phone: "",
      email: "",
      note: "Internal context",
    },
  ];
  const days = [
    {
      id: randomUUID(),
      title: "Arrival",
      items: [
        { id: randomUUID(), name: "Welcome", description: "Meet the group" },
      ],
    },
  ];
  await cmd("content", { notes, contacts, days }, source, 1);
  const before = (await snapshot("finance")).count;
  const target = await cmd(
    "convert",
    {
      name: "Copied draft trip",
      pic: admin,
      people: [admin],
      start: "2026-10-20",
      end: "2026-10-22",
      guests: 30,
    },
    source,
    2,
  );
  const copied = (await snapshot("trips", {}, target)).journeys[0];
  assert.equal(copied.notes[0].body, notes[0].body);
  assert.notEqual(copied.notes[0].id, notes[0].id);
  assert.equal(copied.contacts[0].id, contacts[0].id);
  assert.notEqual(copied.days[0].items[0].id, days[0].items[0].id);
  assert.equal((await snapshot("finance")).count, before);
  await cmd(
    "content",
    { notes: [{ ...copied.notes[0], body: "Trip-only edit" }] },
    target,
    1,
  );
  assert.equal(
    (await snapshot("sales", {}, source)).journeys[0].notes[0].body,
    notes[0].body,
  );
  await assert.rejects(cmd("restore", {}, source, 3));
  await assert.rejects(
    cmd("content", { notes: [notes[0], notes[0]] }, target, 2),
  );
});
await test("1,000-row ledger is paginated while totals and CSV use all matching rows", async () => {
  await db.exec("reset role");
  await db.query(
    `insert into public.transactions(id,workspace_id,data,trip,amount_idr,transaction_date,direction,category_id,idempotency_key)
    select gen_random_uuid(),$1::uuid,jsonb_build_object('date','2026-08-01','direction',case when n%2=1 then 'in' else 'out' end,'amount',n::text,'category',case when n%2=1 then 'in-0' else 'out-0' end,'trip',null,'title','Scale fixture '||n,'description','Scale fixture '||n,'status','posted','created_by',$2::text,'void_by',null,'void_at',null,'reason','','idempotency_key',key),null,n,'2026-08-01'::date,case when n%2=1 then 'in' else 'out' end,case when n%2=1 then 'in-0' else 'out-0' end,key
    from (select n,gen_random_uuid() key from generate_series(1,1000) n) x`,
    [w, admin],
  );
  await asUser(admin);
  const filters = { from: "2026-08-01", to: "2026-08-31", status: "posted" };
  const first = await snapshot("finance", filters);
  assert.equal(first.count, 1000);
  assert.equal(first.transactions.length, 50);
  assert.deepEqual(first.totals, {
    moneyIn: "250000",
    moneyOut: "250500",
    net: "-500",
  });
  const last = await snapshot("finance", { ...filters, page: "19" });
  assert.equal(last.transactions.length, 50);
  const exported = await db.query<{ rows: unknown[] }>(
    "select public.app_export($1::jsonb) rows",
    [JSON.stringify(filters)],
  );
  assert.equal(exported.rows[0].rows.length, 1000);
});
await test("stale privilege edits cannot restore an old permission set", async () => {
  const current = (await snapshot("people")).people.find(
    (p: any) => p.id === sales,
  );
  await cmd(
    "update_person",
    { privileges: { sales: "none", trips: "view", finance: "none" } },
    sales,
    current.version,
  );
  await assert.rejects(
    cmd(
      "update_person",
      { privileges: { sales: "edit", trips: "edit", finance: "edit" } },
      sales,
      current.version,
    ),
  );
  assert.equal(
    (await snapshot("people")).people.find((p: any) => p.id === sales)
      .privileges.finance,
    "none",
  );
});
await test("historical PIC can be archived and restore requires an eligible replacement", async () => {
  await cmd(
    "update_person",
    { privileges: { sales: "view", trips: "view", finance: "none" } },
    sales,
  );
  const id = await cmd("create_journey", {
    ...leadData,
    pic: sales,
    people: [sales],
  });
  await cmd(
    "update_person",
    { privileges: { sales: "none", trips: "none", finance: "none" } },
    sales,
  );
  await cmd(
    "archive",
    { lost: true, cancel: true, reason: "Synthetic archive" },
    id,
    1,
  );
  await assert.rejects(cmd("restore", {}, id, 2));
  await cmd("restore", { pic: admin }, id, 2);
  assert.equal((await snapshot("sales", {}, id)).journeys[0].pic, admin);
  await assert.rejects(
    cmd("create_journey", {
      ...leadData,
      pic: admin,
      people: [admin],
      client: { bad: "object" },
    }),
  );
});
await asUser(admin);
await test("P1 stable stages rename, default, retire migration and stale edit", async () => {
  const id = await cmd("create_journey", {
    ...leadData,
    pic: admin,
    people: [admin],
  });
  const cfg = await snapshot("configuration");
  const prospect = cfg.salesStages.find((x: any) => x.key === "prospect");
  await cmd(
    "save_stage",
    { id: prospect.id, label: "Qualified", position: 0, is_default: true },
    undefined,
    prospect.version,
  );
  await assert.rejects(
    cmd(
      "save_stage",
      { id: prospect.id, label: "Stale", position: 3 },
      undefined,
      prospect.version,
    ),
  );
  await cmd("stage", { stage: "Prospect" }, id, 1);
  const updated = (await snapshot("configuration")).salesStages.find(
    (x: any) => x.id === "Prospect",
  );
  await cmd(
    "retire_stage",
    { id: "Prospect", replacement: "Drafts" },
    undefined,
    updated.version,
  );
  assert.equal((await snapshot("sales", {}, id)).journeys[0].stage, "Drafts");
  assert.equal(
    (await snapshot("configuration")).salesStages.find(
      (x: any) => x.id === "Drafts",
    ).is_default,
    true,
  );
  await assert.rejects(cmd("stage", { stage: "Prospect" }, id, 3));
});
await test("P1 templates copy new IDs, append/replace, reject stale and malformed content", async () => {
  const id = await cmd("create_journey", {
    ...leadData,
    pic: admin,
    people: [admin],
  });
  const tid = await cmd("save_template", {
    name: "New note",
    kind: "lead_note",
    content: "Template body",
  });
  await cmd("apply_template", { template: tid, mode: "append" }, id, 1);
  let j = (await snapshot("sales", {}, id)).journeys[0];
  assert.equal(j.notes.length, 2);
  assert.equal(j.notes[1].body, "Template body");
  await cmd(
    "save_template",
    { name: "Changed", kind: "lead_note", content: "New body", active: true },
    tid,
    1,
  );
  assert.equal(
    (await snapshot("sales", {}, id)).journeys[0].notes[1].body,
    "Template body",
  );
  await cmd("apply_template", { template: tid, mode: "replace" }, id, 2);
  j = (await snapshot("sales", {}, id)).journeys[0];
  assert.equal(j.notes.length, 1);
  assert.equal(j.notes[0].body, "New body");
  await assert.rejects(
    cmd("apply_template", { template: tid, mode: "replace" }, id, 2),
  );
  await assert.rejects(
    cmd("save_template", {
      name: "Bad",
      kind: "itinerary",
      content: [{ title: "", items: [{ name: "", description: "" }] }],
    }),
  );
  const days = await cmd("save_template", {
    name: "Journey days",
    kind: "itinerary",
    content: [
      { title: "Arrival", items: [{ name: "Bus", description: "Station" }] },
    ],
  });
  await cmd("apply_template", { template: days, mode: "replace" }, id, 3);
  j = (await snapshot("sales", {}, id)).journeys[0];
  assert.equal(j.days[0].title, "Arrival");
  assert.match(j.days[0].items[0].id, /^[0-9a-f-]{36}$/);
});
await test("P1 category history retained and inactive category prevents new entries", async () => {
  const cat = (await snapshot("configuration")).categories.find(
    (x: any) => x.id === "out-0",
  );
  await cmd(
    "save_category",
    {
      id: cat.id,
      name: "Transport revised",
      direction: cat.direction,
      active: false,
    },
    undefined,
    cat.version,
  );
  await assert.rejects(
    cmd("create_transaction", {
      date: "2026-09-01",
      direction: "out",
      amount: "1000",
      category: cat.id,
      trip: null,
      description: "Denied inactive",
      idempotency_key: randomUUID(),
    }),
  );
  await assert.rejects(
    cmd(
      "save_category",
      { id: cat.id, name: "Wrong", direction: "in", active: true },
      undefined,
      cat.version + 1,
    ),
  );
  assert.equal(
    (await snapshot("finance")).categories.find((x: any) => x.id === cat.id)
      .name,
    "Transport revised",
  );
});
await test("P1 Calendar and comparison enforce privileges, dates and saved preferences", async () => {
  await cmd("trip_view", { view: "calendar" });
  assert.equal((await snapshot("trips")).tripView, "calendar");
  const insight = async (mode: string, filters = {}) =>
    (
      await db.query<{ r: any }>("select public.app_insights($1,$2::jsonb) r", [
        mode,
        JSON.stringify(filters),
      ])
    ).rows[0].r;
  const calendar = await insight("calendar", {
    from: "2026-09-01",
    to: "2026-09-30",
  });
  assert.ok(Array.isArray(calendar.rows));
  const comp = await insight("comparison", {
    period: "quarter",
    anchor: "2026-09-01",
  });
  assert.equal(comp.from, "2026-07-01");
  assert.equal(comp.previousFrom, "2026-04-01");
  assert.equal(comp.previousTo, "2026-06-30");
  const analytics = await insight("sales");
  assert.ok(analytics.rows.length > 0);
  assert.ok((await snapshot("audit")).audit.length > 0);
  await asUser(sales);
  await assert.rejects(snapshot("configuration"));
  await assert.rejects(snapshot("audit"));
  await assert.rejects(insight("comparison"));
  await assert.rejects(cmd("save_stage", { label: "Denied", position: 0 }));
  await asUser(admin);
});
await test("P1 sharing whitelist, default gate, snapshot isolation and revocation", async () => {
  const manage = async (
    action: string,
    id: string,
    selection: any = {},
    link: string | null = null,
    version = 1,
    token: string | null = null,
  ) =>
    (
      await db.query<{ r: any }>(
        "select public.app_share_manage($1,$2,$3,$4,$5,$6,7) r",
        [
          action,
          id,
          link,
          version,
          JSON.stringify({ notes: [], contacts: [], ...selection }),
          token,
        ],
      )
    ).rows[0].r;
  const id = await cmd("create_journey", {
    kind: "trip",
    name: "Shared trip",
    client: "Client",
    pic: admin,
    people: [admin],
    start: "2026-09-10",
    end: "2026-09-12",
    guests: 2,
    quote: "5000000",
    stage: "Planned",
  });
  let j = (await snapshot("trips", {}, id)).journeys[0];
  const contact = randomUUID();
  await cmd(
    "content",
    {
      notes: [
        ...j.notes,
        { id: randomUUID(), title: "Hidden", body: "Unselected secret" },
      ],
      contacts: [
        {
          id: contact,
          name: "Public contact",
          role: "Guide",
          organization: "Vendor",
          phone: "123",
          email: "guide@example.test",
          note: "INTERNAL SECRET",
        },
      ],
    },
    id,
    1,
  );
  j = (await snapshot("trips", {}, id)).journeys[0];
  const selection = {
    title: "Public title",
    notes: [j.notes[0].id],
    contacts: [contact],
    itinerary: true,
    dates: true,
  };
  const preview = await manage("preview", id, selection, null, 2);
  assert.equal(preview.contacts[0].note, undefined);
  assert.equal(preview.contacts[0].id, undefined);
  assert.equal(preview.quote, undefined);
  assert.equal(preview.notes.length, 1);
  assert.ok(!JSON.stringify(preview).includes("INTERNAL SECRET"));
  assert.ok(!JSON.stringify(preview).includes("Unselected secret"));
  const token = "a".repeat(64);
  await assert.rejects(manage("create", id, selection, null, 2, token));
  await db.exec("reset role");
  await db.query(
    "update public.workspaces set sharing_enabled=true where id=$1",
    [w],
  );
  await asUser(admin);
  const link = await manage("create", id, selection, null, 2, token);
  assert.equal((await manage("list", id)).links[0].token_hash, undefined);
  const read = async (t: string) =>
    (await db.query<{ r: any }>("select public.app_share_read($1) r", [t]))
      .rows[0].r;
  await db.exec("set role anon");
  assert.deepEqual(await read(token), preview);
  await assert.rejects(db.query("select * from private.share_links"));
  await assert.rejects(db.query("select * from public.journeys"));
  assert.equal(await read("b".repeat(64)), null);
  await asUser(admin);
  await cmd(
    "content",
    { notes: [{ ...j.notes[0], body: "Updated internal" }] },
    id,
    2,
  );
  assert.deepEqual(await read(token), preview);
  await assert.rejects(manage("publish", id, selection, link.id, 2));
  await manage("publish", id, selection, link.id, 3);
  assert.equal((await read(token)).notes[0].body, "Updated internal");
  const next = await manage(
    "regenerate",
    id,
    selection,
    link.id,
    3,
    "c".repeat(64),
  );
  assert.equal(await read(token), null);
  await manage("revoke", id, selection, next.id, 3);
  assert.equal(await read("c".repeat(64)), null);
  await db.exec("reset role");
  await db.query(
    "update public.workspaces set sharing_enabled=false where id=$1",
    [w],
  );
  await asUser(admin);
});
await test("manual invitation readiness is service-only and generation-checked", async () => {
  const id = randomUUID(),
    generation = randomUUID();
  await db.exec("reset role");
  await db.query(
    'insert into private.invitations(id,workspace_id,email,name,privileges,status,generation,invited_by) values($1,$2,\'manual@example.test\',\'Manual\',\'{"sales":"view","trips":"none","finance":"none"}\',\'pending\',$3,$4)',
    [id, w, generation, admin],
  );
  await asUser(admin);
  const ready = async (g: string) =>
    db.query("select public.manual_invitation_ready($1,$2,$3)", [id, g, trips]);
  await assert.rejects(ready(generation));
  await db.exec("set role service_role");
  await assert.rejects(ready(randomUUID()));
  await ready(generation);
  await asUser(admin);
  const invitation = (await snapshot("people")).invitations.find(
    (i: any) => i.id === id,
  );
  assert.equal(invitation.delivery_channel, "manual");
  assert.equal(invitation.status, "sent");
  assert.equal(invitation.provider_user, trips);
  const audit = (await snapshot("audit")).audit;
  assert.ok(!JSON.stringify(audit).includes("token_hash"));
});
await asUser(admin);
await test("P1 Home date filters run before card limits and Calendar includes final day", async () => {
  for (let n = 0; n < 51; n++)
    await cmd("create_task", {
      title: "Early " + n,
      context: "internal",
      assignee: admin,
      due: "2026-11-01",
    });
  const late = await cmd("create_task", {
    title: "Later filtered task",
    context: "internal",
    assignee: admin,
    due: "2026-12-31",
  });
  const home = await snapshot("home", {
    from: "2026-12-31",
    to: "2026-12-31",
    context: "internal",
  });
  assert.equal(home.tasks.length, 1);
  assert.equal(home.tasks[0].id, late);
  assert.equal(home.taskCounts.Assigned, 1);
  const calendar = (
    await db.query<{ r: any }>("select public.app_insights('calendar',$1) r", [
      JSON.stringify({ from: "2026-09-12", to: "2026-09-12" }),
    ])
  ).rows[0].r;
  assert.ok(calendar.rows.some((r: any) => r.name === "Shared trip"));
  const comp = (
    await db.query<{ r: any }>(
      "select public.app_insights('comparison',$1) r",
      [JSON.stringify({ period: "month", anchor: "2026-09-01" })],
    )
  ).rows[0].r;
  assert.deepEqual(
    comp.previous,
    (
      await snapshot("finance", {
        from: "2026-08-01",
        to: "2026-08-31",
        status: "posted",
      })
    ).totals,
  );
  assert.deepEqual(
    comp.current,
    (
      await snapshot("finance", {
        from: "2026-09-01",
        to: "2026-09-30",
        status: "posted",
      })
    ).totals,
  );
});
await test("local timezone snapshot, instant range and future-date validation agree", async () => {
  await asUser(admin);
  for (const timezone of [
    "America/Adak",
    "Pacific/Kiritimati",
    "Europe/Istanbul",
    "UTC",
  ]) {
    const state = await snapshot("home", { timezone });
    const expected = await db.query<{ date_text: string }>(
      "select (now() at time zone $1)::date::text as date_text",
      [timezone],
    );
    assert.equal(state.today, expected.rows[0].date_text);
    assert.equal(state.timezone, timezone);
  }
  await assert.rejects(snapshot("home", { timezone: "Invalid/Timezone" }));
  const dates = await db.query<{ early: string; late: string }>(
    "select (now() at time zone 'Etc/GMT+12')::date::text early,(now() at time zone 'Pacific/Kiritimati')::date::text late",
  );
  const { early, late } = dates.rows[0];
  assert.ok(late > early);
  const data = {
    idempotency_key: randomUUID(),
    date: late,
    direction: "in",
    amount: "1",
    category: "other_in",
    description: "Timezone boundary test",
    title: "Timezone boundary test",
    trip: "",
  };
  // Use an existing seeded category; the example key is not a generated ID.
  data.category = (await snapshot("finance")).categories.find(
    (c: any) => c.direction === "in",
  ).id;
  await assert.rejects(
    db.query("select public.app_command($1::jsonb)", [
      JSON.stringify({
        action: "create_transaction",
        timezone: "Etc/GMT+12",
        data,
      }),
    ]),
    /Future transaction date|Tanggal transaksi di masa depan/,
  );
  const result = await db.query<{ id: string }>(
    "select public.app_command($1::jsonb) id",
    [
      JSON.stringify({
        action: "create_transaction",
        timezone: "Pacific/Kiritimati",
        data,
      }),
    ],
  );
  const saved = (
    await snapshot("finance", {
      from: late,
      to: late,
      timezone: "Pacific/Kiritimati",
    })
  ).transactions.find((t: any) => t.id === result.rows[0].id);
  assert.equal(saved.date, late);
  assert.match(saved.created_at, /(Z|\+00:00)$/);
  const id = await cmd("create_journey", {
    ...leadData,
    pic: admin,
    people: [admin],
  });
  await db.exec("reset role");
  await db.query(
    "update public.journeys set created_at='2026-10-14T00:30:00Z' where id=$1",
    [id],
  );
  await asUser(admin);
  const query = async (timezone: string, day: string) =>
    (
      await db.query<{ r: any }>(
        "select public.app_insights('sales',$1::jsonb) r",
        [JSON.stringify({ timezone, from: day, to: day })],
      )
    ).rows[0].r.rows;
  assert.ok(
    (await query("America/Los_Angeles", "2026-10-13")).some(
      (j: any) => j.id === id,
    ),
  );
  assert.ok(
    !(await query("America/Los_Angeles", "2026-10-14")).some(
      (j: any) => j.id === id,
    ),
  );
  assert.ok(
    (await query("Europe/Istanbul", "2026-10-14")).some(
      (j: any) => j.id === id,
    ),
  );
});
await test("Trip pipeline is fixed, terminals archive and conversion starts Planned", async () => {
  await asUser(admin);
  const stages = (await snapshot("trips")).tripStages.filter(
    (s: any) => s.active && s.semantic === "open",
  );
  assert.deepEqual(
    stages.map((s: any) => s.id),
    ["Planned", "Confirmed", "In Progress"],
  );
  await assert.rejects(cmd("save_trip_stage", { label: "Other", position: 0 }));
  await assert.rejects(
    cmd("retire_trip_stage", { id: "Planned", replacement: "Confirmed" }),
  );
  for (const terminal of ["Completed", "Cancelled"]) {
    const id = await cmd("create_journey", {
      ...leadData,
      kind: "trip",
      pic: admin,
      people: [admin],
      stage: "Planned",
      start: "2026-10-20",
      end: "2026-10-21",
    });
    await cmd("stage", { stage: terminal }, id, 1);
    assert.equal(
      (await snapshot("trips", {}, id)).journeys[0].lifecycle,
      "archived",
    );
    assert.ok(
      !(await snapshot("trips")).journeys.some((j: any) => j.id === id),
    );
    assert.ok(
      (await snapshot("trips", { lifecycle: "archive" })).journeys.some(
        (j: any) => j.id === id,
      ),
    );
  }
});
await test("P2 budgets are exact plans, exclude void cash, reject stale writes and audit selected fields", async () => {
  await asUser(admin);
  const id = await cmd("create_journey", {
    ...leadData,
    kind: "trip",
    pic: admin,
    people: [admin],
    stage: undefined,
    start: "2026-10-20",
    end: "2026-10-21",
  });
  const category = (await snapshot("finance")).categories.find(
    (x: any) => x.direction === "out" && x.active,
  ).id;
  const data = { trip: id, category, amount: "9007199254740993" };
  await cmd("save_budget", data);
  let row = (await snapshot("finance", { budget_trip: id })).budgets.find(
    (x: any) => x.category === category,
  );
  assert.equal(row.budget, data.amount);
  assert.equal(row.actual, "0");
  await assert.rejects(
    cmd("save_budget", { ...data, amount: "-1" }, undefined, row.version),
  );
  await assert.rejects(
    cmd("save_budget", { ...data, amount: "1.555" }, undefined, row.version),
  );
  await assert.rejects(
    cmd(
      "save_budget",
      { ...data, amount: "9223372036854775808" },
      undefined,
      row.version,
    ),
  );
  const beforeCount = (await snapshot("finance")).count;
  await cmd("save_budget", { ...data, amount: "100" }, undefined, row.version);
  await assert.rejects(cmd("save_budget", data, undefined, row.version));
  assert.equal((await snapshot("finance")).count, beforeCount);
  const tx = await cmd("create_transaction", {
    trip: id,
    category,
    amount: "20",
    direction: "out",
    date: (await snapshot("finance")).today,
    description: "Budget actual",
    idempotency_key: randomUUID(),
  });
  row = (await snapshot("finance", { budget_trip: id })).budgets.find(
    (x: any) => x.category === category,
  );
  assert.equal(row.actual, "20");
  assert.equal(row.budget, "100");
  const entry = (await snapshot("finance")).transactions.find(
    (x: any) => x.id === tx,
  );
  await cmd(
    "void_transaction",
    { reason: "Fixture reversal" },
    tx,
    entry.version,
  );
  row = (await snapshot("finance", { budget_trip: id })).budgets.find(
    (x: any) => x.category === category,
  );
  assert.equal(row.actual, "0");
  await cmd("save_budget", { ...data, amount: "0" }, undefined, row.version);
  row = (await snapshot("finance", { budget_trip: id })).budgets.find(
    (x: any) => x.category === category,
  );
  assert.equal(row.budget, "0");
  const event = (
    await snapshot("audit", { action: "save_budget", actor: admin })
  ).audit.find((a: any) => a.entity === id);
  assert.equal(event.metadata.after.amount, "0");
  assert.deepEqual(Object.keys(event.metadata.after).sort(), [
    "amount",
    "category",
    "direction",
  ]);
  await db.exec("reset role");
  await db.query(
    "update private.audit_events set at='2026-10-14T00:30:00Z' where id=$1",
    [event.id],
  );
  await asUser(admin);
  assert.ok(
    (
      await snapshot("audit", {
        from: "2026-10-13",
        to: "2026-10-13",
        timezone: "America/Los_Angeles",
        action: "save_budget",
      })
    ).audit.some((a: any) => a.id === event.id),
  );
  assert.ok(
    !(
      await snapshot("audit", {
        from: "2026-10-14",
        to: "2026-10-14",
        timezone: "America/Los_Angeles",
        action: "save_budget",
      })
    ).audit.some((a: any) => a.id === event.id),
  );
  await assert.rejects(cmd("save_budget", { ...data, trip: lead }));
  await assert.rejects(cmd("save_budget", { ...data, trip: randomUUID() }));
});
await test("P2 Finance projections and pipeline writes obey module privileges", async () => {
  await db.exec("reset role");
  const tripOnly = randomUUID(),
    financeOnly = randomUUID();
  for (const [id, name, privileges] of [
    [tripOnly, "P2 Trips", { sales: "none", trips: "view", finance: "none" }],
    [
      financeOnly,
      "P2 Finance",
      { sales: "none", trips: "none", finance: "view" },
    ],
  ] as const) {
    await db.query("insert into auth.users(id,email) values($1,$2)", [
      id,
      id + "@example.test",
    ]);
    await db.query(
      "insert into public.memberships(id,workspace_id,name,email,role,status,privileges) values($1,$2,$3,$4,'member','active',$5)",
      [id, w, name, id + "@example.test", JSON.stringify(privileges)],
    );
  }
  await asUser(tripOnly);
  const tripsState = await snapshot("trips");
  assert.ok(tripsState.tripStages.length);
  assert.equal(tripsState.budgets, undefined);
  await assert.rejects(snapshot("audit"));
  assert.equal(
    (await db.query("select * from public.trip_budgets")).rows.length,
    0,
  );
  await assert.rejects(
    cmd("save_budget", { trip: trip, category: "out-0", amount: "1" }),
  );
  await assert.rejects(
    cmd("save_trip_stage", {
      label: "Forbidden",
      position: 5,
      semantic: "open",
    }),
  );
  await assert.rejects(snapshot("configuration"));
  await asUser(financeOnly);
  const financeState = await snapshot("finance");
  assert.equal(financeState.tripStages, undefined);
  assert.equal(financeState.budgets.length, 0);
  const target = financeState.journeys[0].id;
  assert.ok(
    (await snapshot("finance", { budget_trip: target })).budgets.length,
  );
  await assert.rejects(
    cmd("save_budget", { trip: target, category: "out-0", amount: "1" }),
  );
  await assert.rejects(
    db.query(
      "insert into public.trip_budgets(workspace_id,trip_id,category_id,amount_idr) values($1,$2,'out-0',1)",
      [w, target],
    ),
  );
  await asUser(admin);
});
await test("multiple admins retain explicit privileges and protect the last active administrator", async () => {
  await asUser(admin);
  const second = randomUUID();
  await db.exec("reset role");
  await db.query(
    "insert into auth.users(id,email) values($1,'second-admin@example.test')",
    [second],
  );
  await db.query(
    "insert into public.memberships(id,workspace_id,name,email,role,status,privileges) values($1,$2,'Second admin','second-admin@example.test','member','active',$3)",
    [
      second,
      w,
      JSON.stringify({
        sales: "none",
        trips: "none",
        finance: "view",
        docs: "none",
      }),
    ],
  );
  await asUser(admin);
  await cmd("update_person", { role: "admin" }, second);
  await asUser(second);
  assert.equal((await snapshot("people")).user.role, "admin");
  assert.ok((await snapshot("home", { assignee: "all" })).tasks.length);
  await assert.rejects(snapshot("sales"));
  await assert.rejects(cmd("create_transaction", {}));
  // Promoted admin can manage the first; a last-admin demotion cannot commit.
  await cmd("update_person", { role: "member" }, admin);
  await assert.rejects(cmd("update_person", { role: "member" }, second));
  await assert.rejects(cmd("deactivate", {}, second));
  await cmd("update_person", { role: "admin" }, admin);
  await asUser(admin);
  await cmd("update_person", { role: "member" }, second);
});
await test("decimal corrections remain pending until admin review; members cannot confirm or void", async () => {
  await asUser(admin);
  const editor = randomUUID();
  await db.exec("reset role");
  await db.query(
    "insert into auth.users(id,email) values($1,'finance-editor@example.test')",
    [editor],
  );
  await db.query(
    "insert into public.memberships(id,workspace_id,name,email,role,status,privileges) values($1,$2,'Finance editor','finance-editor@example.test','member','active',$3)",
    [
      editor,
      w,
      JSON.stringify({
        sales: "none",
        trips: "none",
        finance: "edit",
        docs: "none",
      }),
    ],
  );
  await asUser(editor);
  const entry = {
    title: "Vendor invoice",
    description: "",
    date: "2026-09-01",
    amount: "9007199254740993.51",
    direction: "out",
    category: "out-1",
    trip: null,
    idempotency_key: randomUUID(),
  };
  const id = await cmd("create_transaction", entry);
  await assert.rejects(
    cmd("create_transaction", {
      ...entry,
      title: "",
      idempotency_key: randomUUID(),
    }),
  );
  await assert.rejects(
    cmd("void_transaction", { reason: "Not allowed" }, id, 1),
  );
  const baseline = (await snapshot("finance")).totals.net;
  await cmd(
    "edit_transaction",
    { ...entry, amount: "9007199254740993.52", reason: "Fix invoice cents" },
    id,
    1,
  );
  let snap = await snapshot("finance");
  assert.equal(snap.totals.net, baseline);
  const correction = snap.corrections.find((c: any) => c.transaction_id === id);
  assert.equal(correction.original.amount, entry.amount);
  await assert.rejects(
    cmd("approve_correction", {}, correction.id, correction.version),
  );
  await assert.rejects(
    cmd(
      "reject_correction",
      { reason: "Not allowed" },
      correction.id,
      correction.version,
    ),
  );
  await assert.rejects(
    cmd("edit_transaction", { ...entry, reason: "Duplicate" }, id, 1),
  );
  await asUser(admin);
  await cmd("approve_correction", {}, correction.id, correction.version);
  snap = await snapshot("finance");
  const changed = snap.transactions.find((t: any) => t.id === id);
  assert.equal(changed.amount, "9007199254740993.52");
  assert.equal(changed.description, "");
  assert.equal(changed.confirmed_by, admin);
  assert.equal(
    snap.corrections.some((c: any) => c.transaction_id === id),
    false,
  );
  await assert.rejects(
    cmd("approve_correction", {}, correction.id, correction.version),
  );
  await cmd(
    "edit_transaction",
    { ...entry, amount: "1.25", reason: "Should be rejected" },
    id,
    changed.version,
  );
  const rejected = (await snapshot("finance")).corrections.find(
    (c: any) => c.transaction_id === id,
  );
  await cmd(
    "reject_correction",
    { reason: "Invoice unchanged" },
    rejected.id,
    rejected.version,
  );
  assert.equal(
    (await snapshot("finance")).transactions.find((t: any) => t.id === id)
      .amount,
    "9007199254740993.52",
  );
  await cmd(
    "edit_transaction",
    { ...entry, amount: "1.25", reason: "Pending before void" },
    id,
    changed.version,
  );
  const voidPending = (await snapshot("finance")).corrections.find(
    (c: any) => c.transaction_id === id,
  );
  await cmd(
    "void_transaction",
    { reason: "Duplicate invoice" },
    id,
    changed.version,
  );
  await assert.rejects(
    cmd("approve_correction", {}, voidPending.id, voidPending.version),
  );
});
await test("Confirmed trips advance at H-2 in workspace time while Planned waits", async () => {
  await asUser(admin);
  const boundary = await db.query<{ h2: string; h3: string }>(
    "select to_char((now() at time zone 'Asia/Jakarta')::date+2,'YYYY-MM-DD') h2,to_char((now() at time zone 'Asia/Jakarta')::date+3,'YYYY-MM-DD') h3",
  );
  const { h2, h3 } = boundary.rows[0];
  const fixture = {
    ...leadData,
    kind: "trip",
    pic: admin,
    people: [admin],
    stage: "Confirmed",
    start: h3,
    end: h3,
    quote: "1250000.25",
  };
  const id = await cmd("create_journey", fixture);
  assert.equal(
    (await snapshot("trips", {}, id)).journeys[0].stage,
    "Confirmed",
  );
  await cmd("update_journey", { start: h2 }, id, 1);
  const progress = (await snapshot("trips", { timezone: "Etc/GMT+12" }, id))
    .journeys[0];
  assert.equal(progress.stage, "In Progress");
  assert.equal(progress.version, 3);
  assert.equal((await snapshot("trips", {}, id)).journeys[0].version, 3);
  const planned = await cmd("create_journey", {
    ...fixture,
    stage: "Planned",
    start: h2,
  });
  assert.equal(
    (await snapshot("trips", {}, planned)).journeys[0].stage,
    "Planned",
  );
  await cmd("archive", { outcome: "completed" }, id, progress.version);
  assert.equal(
    (await snapshot("trips", {}, id)).journeys[0].stage,
    "Completed",
  );
  assert.equal(
    (await snapshot("trips", {}, id)).journeys[0].lifecycle,
    "archived",
  );
});
const docsReader = randomUUID();
await test("Internal Docs enforce view/edit privileges, immutable creator, templates and optimistic saves", async () => {
  await asUser(admin);
  const person = (await snapshot("people")).user;
  await cmd(
    "update_person",
    { privileges: { ...person.privileges, docs: "edit" } },
    admin,
    person.version,
  );
  const doc = {
    title: "Operations SOP",
    date: "2026-10-14",
    category: "SOP",
    body: "## Checklist\n\n- [ ] Review **invoice**\n\n| Item | Value |\n| --- | --- |\n| Budget | 100 |",
  };
  const id = await cmd("create_doc", doc);
  const saved = (await snapshot("docs", {}, id)).documents[0];
  assert.equal(saved.creator, admin);
  assert.equal(saved.body, doc.body);
  assert.equal((await snapshot("docs")).documents[0].body, undefined);
  assert.equal((await snapshot("docs", { search: "Operations" })).count, 1);
  assert.ok(
    (await snapshot("docs")).templates.some(
      (t: any) => t.kind === "internal_doc",
    ),
  );
  await cmd(
    "update_doc",
    { ...doc, title: "Updated SOP", creator: trips },
    id,
    1,
  );
  assert.equal((await snapshot("docs", {}, id)).documents[0].creator, admin);
  await assert.rejects(cmd("update_doc", doc, id, 1));
  await assert.rejects(
    cmd("update_doc", { ...doc, body: "x".repeat(250001) }, id, 2),
  );
  await cmd(
    "update_doc",
    { ...doc, title: "Updated SOP", body: "x".repeat(60000) },
    id,
    2,
  );
  await db.exec("reset role");
  await db.query(
    "insert into auth.users(id,email) values($1,'docs-reader@example.test')",
    [docsReader],
  );
  await db.query(
    "insert into public.memberships(id,workspace_id,name,email,role,status,privileges) values($1,$2,'Docs reader','docs-reader@example.test','member','active',$3)",
    [
      docsReader,
      w,
      JSON.stringify({
        sales: "none",
        trips: "none",
        finance: "none",
        docs: "view",
      }),
    ],
  );
  await asUser(docsReader);
  assert.equal(
    (await snapshot("docs", {}, id)).documents[0].title,
    "Updated SOP",
  );
  await assert.rejects(cmd("update_doc", doc, id, 2));
  await assert.rejects(
    cmd("save_template", {
      name: "Denied",
      kind: "internal_doc",
      content: "Test",
    }),
  );
  await assert.rejects(
    db.query("update public.internal_docs set body='FORGED'"),
  );
  await asUser(admin);
  await cmd("save_template", {
    name: "SOP template",
    kind: "internal_doc",
    content: "## SOP",
  });
  await db.exec("reset role;set role anon");
  await assert.rejects(db.query("select * from public.internal_docs"));
  await asUser(sales);
  await assert.rejects(snapshot("docs"));
  assert.equal(
    (await db.query("select * from public.internal_docs")).rows.length,
    0,
  );
  await asUser(admin);
});
await test("Docs sharing publishes only an expiring read-only snapshot and supports revoke", async () => {
  await asUser(admin);
  const id = (await snapshot("docs")).documents[0].id;
  const doc = (await snapshot("docs", {}, id)).documents[0];
  const token = "e".repeat(64);
  const manage = async (action: string, link?: string, version = doc.version) =>
    (
      await db.query<{ r: any }>(
        "select public.app_doc_share_manage($1,$2,$3,$4,$5,7) r",
        [action, id, link || null, version, token],
      )
    ).rows[0].r;
  const link = await manage("create");
  await asUser(docsReader);
  await assert.rejects(manage("create"));
  await db.exec("reset role;set role anon");
  let publicDoc = (
    await db.query<{ r: any }>("select public.app_share_read($1) r", [token])
  ).rows[0].r;
  assert.equal(publicDoc.title, doc.title);
  assert.equal(publicDoc.notes[0].body, doc.body);
  assert.equal(publicDoc.creator, undefined);
  assert.equal(publicDoc.privileges, undefined);
  await asUser(admin);
  await cmd(
    "update_doc",
    { ...doc, body: "Updated private draft" },
    id,
    doc.version,
  );
  publicDoc = (
    await db.query<{ r: any }>("select public.app_share_read($1) r", [token])
  ).rows[0].r;
  assert.equal(publicDoc.notes[0].body, doc.body);
  await assert.rejects(manage("publish", link.id));
  await manage("publish", link.id, doc.version + 1);
  assert.equal(
    (await db.query<{ r: any }>("select public.app_share_read($1) r", [token]))
      .rows[0].r.notes[0].body,
    "Updated private draft",
  );
  await manage("revoke", link.id, doc.version + 1);
  assert.equal(
    (await db.query<{ r: any }>("select public.app_share_read($1) r", [token]))
      .rows[0].r,
    null,
  );
});
// Live bearer Trip access: actual anonymous RPC calls, not member-session simulations.
const liveToken = "a".repeat(64),
  secondToken = "b".repeat(64),
  viewerToken = "c".repeat(64);
const livePermissions = {
  overview: "view",
  notes: "edit",
  itinerary: "edit",
  contacts: "edit",
  tasks: "edit",
  finance: "edit",
};
let liveLink = "",
  publicTask = "",
  requestId = "",
  otherRequest = "";
async function manageLive(
  action: string,
  token: string | null,
  permissions: Record<string, string> = livePermissions,
  link: string | null = null,
  version: number | null = null,
) {
  const r = await db.query<{ d: any }>(
    "select public.app_trip_share_manage($1,$2,$3,$4,$5::jsonb,$6,7) d",
    [action, trip, link, version, JSON.stringify(permissions), token],
  );
  return r.rows[0].d;
}
async function anonymous() {
  await db.exec("reset role");
  await db.query("select set_config('request.jwt.claim.sub','',false)");
  await db.exec("set role anon");
}
async function liveRead(token = liveToken) {
  const r = await db.query<{ d: any }>(
    "select public.app_trip_public_read($1) d",
    [token],
  );
  return r.rows[0].d;
}
async function liveWrite(
  action: string,
  data = {},
  id?: string,
  version?: number,
  token = liveToken,
) {
  const r = await db.query<{ id: string }>(
    "select public.app_trip_public_command($1,$2::jsonb) id",
    [token, JSON.stringify({ action, data, id, version, timezone: "UTC" })],
  );
  return r.rows[0].id;
}
await test("live Trip link management requires Trips edit and Finance sharing requires Finance edit", async () => {
  await asUser(trips);
  await assert.rejects(manageLive("create", liveToken));
  await asUser(admin);
  liveLink = (await manageLive("create", liveToken)).id;
  await manageLive("create", secondToken);
  await manageLive("create", viewerToken, {
    ...livePermissions,
    notes: "view",
    itinerary: "none",
    tasks: "view",
    finance: "view",
  });
  publicTask = await cmd("create_task", {
    context: "trip",
    parent: trip,
    assignee: "public",
    title: "Public only task",
    description: "For guests",
    due: "",
  });
  await cmd("create_task", {
    context: "trip",
    parent: trip,
    assignee: admin,
    title: "INTERNAL TASK NEVER PUBLIC",
    due: "",
  });
});
await test("public link request budgets are isolated and invalid tokens do not allocate buckets", async () => {
  await db.exec("reset role");
  await db.query(
    "insert into private.share_rate(bucket,window_start,hits) values($1,date_trunc('minute',clock_timestamp()),300) on conflict(bucket) do update set window_start=excluded.window_start,hits=300",
    ["live:" + liveLink],
  );
  await anonymous();
  await assert.rejects(liveRead(), (error: any) => error.code === "PT429");
  assert.ok((await liveRead(secondToken)).journey);
  await db.exec("reset role");
  const before = (
    await db.query<{ n: number }>(
      "select count(*)::int n from private.share_rate",
    )
  ).rows[0].n;
  await anonymous();
  await assert.rejects(liveRead("f".repeat(64)));
  await db.exec("reset role");
  assert.equal(
    (
      await db.query<{ n: number }>(
        "select count(*)::int n from private.share_rate",
      )
    ).rows[0].n,
    before,
  );
  await db.query("delete from private.share_rate where bucket=$1", [
    "live:" + liveLink,
  ]);
  // Snapshot requests use independent buckets, including different publication kinds.
  const snapshotToken = "d".repeat(64),
    otherSnapshotToken = "e".repeat(64);
  const links = await db.query<{ id: string }>(
    "insert into private.contact_share_links(workspace_id,token_hash,payload,expires_at,created_by) values($1,encode(sha256(convert_to($2,'UTF8')),'hex'),'{\"kind\":\"internal_contacts\",\"contacts\":[]}',now()+interval '1 day',$3),($1,encode(sha256(convert_to($4,'UTF8')),'hex'),'{\"kind\":\"internal_contacts\",\"contacts\":[]}',now()+interval '1 day',$3) returning id",
    [w, snapshotToken, admin, otherSnapshotToken],
  );
  await db.query(
    "insert into private.share_rate(bucket,window_start,hits) values($1,date_trunc('minute',clock_timestamp()),300)",
    ["snapshot:contacts:" + links.rows[0].id],
  );
  await anonymous();
  assert.equal(
    (
      await db.query<{ d: any }>("select public.app_share_read($1) d", [
        snapshotToken,
      ])
    ).rows[0].d,
    null,
  );
  assert.equal(
    (
      await db.query<{ d: any }>("select public.app_share_read($1) d", [
        otherSnapshotToken,
      ])
    ).rows[0].d.kind,
    "internal_contacts",
  );
  await db.exec("reset role");
  // A new minute restores the exhausted capability's budget.
  await db.query(
    "update private.share_rate set window_start=clock_timestamp()-interval '2 minutes' where bucket=$1",
    ["snapshot:contacts:" + links.rows[0].id],
  );
  await anonymous();
  assert.ok(
    (
      await db.query<{ d: any }>("select public.app_share_read($1) d", [
        snapshotToken,
      ])
    ).rows[0].d,
  );
});
await test("anonymous live projection hides member tasks, all ledger data and member identity", async () => {
  await anonymous();
  const d = await liveRead();
  assert.equal(d.tasks.length, 1);
  assert.equal(d.tasks[0].id, publicTask);
  assert.equal(d.tasks[0].assignee, "public");
  assert.equal(d.journey.pic, "");
  assert.equal(d.journey.quote, "");
  assert.deepEqual(d.journey.people, []);
  assert.equal(d.transactions, undefined);
  assert.equal(d.tasks[0].created_by, undefined);
  assert.deepEqual((await liveRead(viewerToken)).journey.days, []);
  await assert.rejects(db.query("select * from private.trip_submissions"));
  await assert.rejects(db.query("select * from private.trip_access_links"));
});
await test("public content edit is live, stale writes fail, hidden and viewer tabs reject writes", async () => {
  await anonymous();
  let d = await liveRead();
  const notes = d.journey.notes.map((n: any) => ({
    ...n,
    body: "LIVE PUBLIC UPDATE",
  }));
  await liveWrite("content", { notes }, trip, d.journey.version);
  assert.equal((await liveRead()).journey.notes[0].body, "LIVE PUBLIC UPDATE");
  await assert.rejects(
    liveWrite("content", { notes }, trip, d.journey.version),
  );
  d = await liveRead();
  await assert.rejects(
    liveWrite("content", { notes }, trip, d.journey.version, viewerToken),
  );
  await assert.rejects(
    liveWrite(
      "content",
      { days: d.journey.days },
      trip,
      d.journey.version,
      viewerToken,
    ),
  );
  await assert.rejects(
    liveWrite("content", { notes, contacts: [] }, trip, d.journey.version),
  );
  await assert.rejects(
    liveWrite("update_journey", { quote: "1" }, trip, d.journey.version),
  );
});
await test("public tasks edit only Public tasks in their own Trip, can be reassigned by members", async () => {
  await anonymous();
  let d = await liveRead();
  await liveWrite(
    "task_status",
    { status: "Doing" },
    publicTask,
    d.tasks[0].version,
  );
  await assert.rejects(liveWrite("task_status", { status: "Done" }, task, 1));
  await asUser(admin);
  await cmd(
    "update_task",
    { assignee: admin, title: "Member task now", description: "", due: "" },
    publicTask,
    2,
  );
  await anonymous();
  assert.equal((await liveRead()).tasks.length, 0);
  await assert.rejects(
    liveWrite("task_status", { status: "Done" }, publicTask, 3),
  );
  await asUser(admin);
  await cmd(
    "update_task",
    { assignee: "public", title: "Public again", description: "", due: "" },
    publicTask,
    3,
  );
  await anonymous();
  assert.equal((await liveRead()).tasks.length, 1);
});
const publicCash = {
  title: "Guest expense",
  date: "2020-01-01",
  direction: "out",
  amount: "1234.56",
  category: "out-1",
  description: "Guest receipt",
  idempotency_key: randomUUID(),
};
await test("public transactions remain outside ledger, retry safely, and isolate status by link", async () => {
  await anonymous();
  requestId = await liveWrite("submit_transaction", publicCash);
  assert.equal(await liveWrite("submit_transaction", publicCash), requestId);
  await assert.rejects(
    liveWrite("submit_transaction", { ...publicCash, amount: "999" }),
  );
  await assert.rejects(
    liveWrite(
      "submit_transaction",
      publicCash,
      undefined,
      undefined,
      viewerToken,
    ),
  );
  assert.equal((await liveRead()).submissions[0].status, "pending");
  assert.equal((await liveRead(secondToken)).submissions.length, 0);
  otherRequest = await liveWrite(
    "submit_transaction",
    { ...publicCash, idempotency_key: randomUUID() },
    undefined,
    undefined,
    secondToken,
  );
  await asUser(admin);
  assert.equal(
    (
      await db.query(
        "select id from public.transactions where idempotency_key=$1",
        [requestId],
      )
    ).rows.length,
    0,
  );
  assert.ok(
    (await snapshot("trips", {}, trip)).submissions.some(
      (x: any) => x.id === requestId,
    ),
  );
});
await test("Finance edit member approves public cash exactly once; viewer cannot approve", async () => {
  await asUser(trips);
  await assert.rejects(cmd("approve_submission", {}, requestId, 1));
  await asUser(admin);
  const tx = await cmd("approve_submission", {}, requestId, 1);
  await assert.rejects(cmd("approve_submission", {}, requestId, 1));
  const rows = await db.query<{ amount: string }>(
    "select amount_idr::text amount from public.transactions where id=$1",
    [tx],
  );
  assert.equal(rows.rows[0].amount, "1234.56");
  await anonymous();
  assert.equal((await liveRead()).submissions[0].status, "approved");
  assert.equal((await liveRead()).transactions, undefined);
});
await test("rejection records reason without posting cash and contacts expose approved notes only", async () => {
  await asUser(admin);
  await assert.rejects(
    cmd("reject_submission", { reason: "" }, otherRequest, 1),
  );
  await cmd(
    "reject_submission",
    { reason: "Receipt missing" },
    otherRequest,
    1,
  );
  await anonymous();
  assert.equal(
    (await liveRead(secondToken)).submissions[0].review_reason,
    "Receipt missing",
  );
  const d = await liveRead();
  const contact = {
    id: randomUUID(),
    name: "Guest guide",
    phone: "123",
    email: "guide@example.test",
    note: "PUBLIC CONTACT NOTE",
    role: "",
    organization: "",
  };
  await liveWrite("content", { contacts: [contact] }, trip, d.journey.version);
  assert.equal(
    (await liveRead()).journey.contacts[0].note,
    "PUBLIC CONTACT NOTE",
  );
});
await test("live permissions downgrade, revoke and expired links immediately deny anonymous access", async () => {
  await asUser(admin);
  await manageLive(
    "publish",
    null,
    { ...livePermissions, notes: "none", tasks: "none" },
    liveLink,
    1,
  );
  await anonymous();
  assert.deepEqual((await liveRead()).journey.notes, []);
  assert.deepEqual((await liveRead()).tasks, []);
  await assert.rejects(
    liveWrite("task_status", { status: "Done" }, publicTask, 4),
  );
  await asUser(admin);
  await manageLive("revoke", null, livePermissions, liveLink, 2);
  assert.ok(
    !(await manageLive("list", null)).links.some((l: any) => l.id === liveLink),
  );
  await db.exec("reset role");
  assert.equal(
    (
      await db.query("select id from private.trip_access_links where id=$1", [
        liveLink,
      ])
    ).rows.length,
    0,
  );
  const retained = (
    await db.query<{ link_id: string | null }>(
      "select link_id from private.trip_submissions where id=$1",
      [requestId],
    )
  ).rows;
  assert.equal(retained.length, 1);
  assert.equal(retained[0].link_id, null);
  await anonymous();
  await assert.rejects(liveRead());
  await db.exec("reset role");
  await db.query(
    "update private.trip_access_links set expires_at=now()-interval '1 second' where token_hash=encode(sha256(convert_to($1,'UTF8')),'hex')",
    [secondToken],
  );
  await anonymous();
  await assert.rejects(liveRead(secondToken));
});
await test("Home badge counts only the current user's open tasks across every module and page", async () => {
  await db.exec("reset role");
  await db.query(
    "update public.memberships set privileges=$1::jsonb,status='active' where id=$2",
    [
      JSON.stringify({
        sales: "edit",
        trips: "edit",
        finance: "edit",
        docs: "edit",
      }),
      admin,
    ],
  );
  await asUser(admin);
  for (let index = 0; index < 55; index++)
    await cmd("create_task", {
      title: `Badge task ${index}`,
      context: "internal",
      assignee: admin,
      due: "",
    });
  const expected = (
    await db.query<{ n: number }>(
      "select count(*)::integer n from public.tasks where workspace_id=$1 and assignee=$2 and data->>'status'<>'Done' and data->>'cancelled_at' is null",
      [w, admin],
    )
  ).rows[0].n;
  assert.ok(expected >= 55);
  for (const view of [
    "home",
    "sales",
    "trips",
    "finance",
    "docs",
    "people",
    "configuration",
    "audit",
  ])
    assert.equal(
      (await snapshot(view, { search: "nonmatching", page: "2" }))
        .homeTaskCount,
      expected,
      view,
    );
});
await test("Internal contacts retain archived sources, optimistic saves and read-only share revocation", async () => {
  await asUser(admin);
  const source = await cmd("create_journey", {
    ...leadData,
    pic: admin,
    people: [admin],
    name: "Directory source",
  });
  const sourceContact = {
    id: randomUUID(),
    name: "Source contact",
    role: "",
    organization: "",
    phone: "123",
    email: "",
    note: "Source note",
  };
  await cmd("content", { contacts: [sourceContact] }, source, 1);
  await cmd("archive", { reason: "Directory archive test" }, source, 2);
  const internal = {
    ...sourceContact,
    id: randomUUID(),
    name: "Internal contact",
  };
  await cmd("save_internal_contacts", { contacts: [internal] }, undefined, 1);
  await assert.rejects(
    cmd("save_internal_contacts", { contacts: [] }, undefined, 1),
  );
  const s = await snapshot("docs", { search: "nonmatching", page: "99" });
  assert.ok(
    s.contactDirectory.some(
      (c: any) => c.source_id === source && c.name === sourceContact.name,
    ),
  );
  assert.ok(
    s.contactDirectory.some(
      (c: any) => c.source_kind === "internal" && c.name === internal.name,
    ),
  );
  assert.equal(s.internalContacts.version, 2);
  const token = "c".repeat(64);
  const manage = async (action: string, id: string | null = null) =>
    (
      await db.query<{ s: any }>(
        "select public.app_contacts_share_manage($1,$2,$3,7) s",
        [action, id, action === "create" ? token : null],
      )
    ).rows[0].s;
  const link = await manage("create");
  await anonymous();
  const shared = (
    await db.query<{ s: any }>("select public.app_share_read($1) s", [token])
  ).rows[0].s;
  assert.equal(shared.kind, "internal_contacts");
  assert.ok(shared.contacts.some((c: any) => c.name === internal.name));
  await assert.rejects(manage("list"));
  await asUser(admin);
  await manage("revoke", link.id);
  await anonymous();
  assert.equal(
    (await db.query<{ s: any }>("select public.app_share_read($1) s", [token]))
      .rows[0].s,
    null,
  );
});
await test("non-admin module editors cannot access Team & Settings or configuration writes", async () => {
  await db.exec("reset role");
  const member = randomUUID();
  await db.query("insert into auth.users(id,email) values($1,$2)", [
    member,
    member + "@example.test",
  ]);
  await db.query(
    "insert into public.memberships(id,workspace_id,name,email,role,status,privileges) values($1,$2,'Module editor',$3,'member','active',$4::jsonb)",
    [
      member,
      w,
      member + "@example.test",
      JSON.stringify({
        sales: "edit",
        trips: "edit",
        finance: "edit",
        docs: "edit",
      }),
    ],
  );
  await asUser(member);
  for (const view of ["people", "configuration", "audit"])
    await assert.rejects(snapshot(view));
  for (const action of [
    "save_stage",
    "retire_stage",
    "save_trip_stage",
    "retire_trip_stage",
    "save_category",
  ])
    await assert.rejects(
      cmd(action, {
        label: "Denied",
        kind: "internal_doc",
        name: "Denied",
        content: "Denied",
      }),
    );
  assert.ok((await snapshot("docs")).internalContacts);
  await cmd("save_template", {
    name: "Editor module template",
    kind: "internal_doc",
    content: "Module workflow",
  });
  await cmd("trip_view", { view: "calendar" });
  await asUser(admin);
  assert.ok((await snapshot("configuration")).user);
  assert.ok((await snapshot("audit")).user);
});
await test("reused contacts deduplicate, cap recent sources, update all links and reject stale edits", async () => {
  await asUser(admin);
  const shared = {
    id: randomUUID(),
    name: "Shared supplier",
    email: "shared.contact@example.test",
    phone: "",
    note: "Initial",
    role: "Vendor",
    organization: "Supplier",
  };
  const existing = (await snapshot("docs")).internalContacts;
  await cmd(
    "save_internal_contacts",
    { contacts: [...existing.contacts, shared] },
    undefined,
    existing.version,
  );
  const parents: string[] = [];
  for (let n = 0; n < 7; n++) {
    const id = await cmd("create_journey", {
      ...leadData,
      name: `Reuse source ${n}`,
      pic: admin,
    });
    parents.push(id);
    await cmd(
      "content",
      { contacts: [{ ...shared, id: n === 0 ? randomUUID() : shared.id }] },
      id,
      1,
    );
  }
  const directory = (await snapshot("docs")).contactDirectory;
  const rows = directory.filter((c: any) => c.email === shared.email);
  assert.equal(rows.length, 1);
  const contact = rows[0];
  assert.equal(contact.sources.length, 5);
  assert.equal(new Set(contact.sources.map((s: any) => s.id)).size, 5);
  assert.ok(!contact.sources.some((s: any) => s.label === "Internal"));
  const changed = {
    ...shared,
    id: contact.id,
    name: "Shared supplier updated",
    email: "updated.contact@example.test",
    note: "Updated everywhere",
  };
  await cmd("edit_contact", { contact: changed }, contact.id, contact.version);
  for (const id of parents) {
    const j = (await snapshot("sales", {}, id)).journeys[0];
    assert.equal(j.contacts[0].name, changed.name);
    assert.equal(j.contacts[0].email, changed.email);
    assert.equal(j.version, 3);
  }
  const internal = (await snapshot("docs")).internalContacts;
  assert.ok(internal.contacts.some((c: any) => c.email === changed.email));
  await assert.rejects(
    cmd("edit_contact", { contact: changed }, contact.id, contact.version),
    /reload/,
  );
  assert.equal(
    (await snapshot("docs")).contactDirectory.filter(
      (c: any) => c.email === changed.email,
    ).length,
    1,
  );
  // Reusing a UUID still yields one directory row if a contextual copy has different text.
  const j = (await snapshot("sales", {}, parents[1])).journeys[0];
  await cmd(
    "content",
    { contacts: [{ ...j.contacts[0], email: "contextual@example.test" }] },
    j.id,
    j.version,
  );
  const now = (await snapshot("docs")).contactDirectory;
  // The directory chooses the canonical UUID; random fixture IDs need not sort first.
  assert.equal(now.filter((c: any) => c.id === contact.id).length, 1);
});
await test("database contact lookup respects module access and contact edits need Internal edit", async () => {
  await db.exec("reset role");
  const member = randomUUID();
  await db.query("insert into auth.users(id,email) values($1,$2)", [
    member,
    member + "@example.test",
  ]);
  await db.query(
    "insert into public.memberships(id,workspace_id,name,email,role,status,privileges) values($1,$2,'Lookup reader',$3,'member','active',$4)",
    [
      member,
      w,
      member + "@example.test",
      JSON.stringify({
        sales: "view",
        trips: "none",
        finance: "none",
        docs: "none",
      }),
    ],
  );
  await asUser(member);
  const directory = (await snapshot("sales")).contactDirectory;
  assert.ok(directory.length);
  assert.ok(
    directory.every((c: any) => c.sources.every((s: any) => s.kind === "lead")),
  );
  await assert.rejects(
    cmd(
      "edit_contact",
      { contact: directory[0] },
      directory[0].id,
      directory[0].version,
    ),
    /Internal edit/,
  );
  await asUser(admin);
});
await test("Docs sorts and column filters run before pagination across more than fifty rows", async () => {
  await asUser(admin);
  for (let n = 0; n < 60; n++)
    await cmd("create_doc", {
      title: `Column demo ${String(n).padStart(2, "0")}`,
      date: n % 2 ? "2026-09-01" : "2026-08-01",
      category: "Column Regression",
      body: "Column controls",
    });
  const first = await snapshot("docs", {
    category: "Column Regression",
    sort: "title",
    order: "desc",
  });
  assert.equal(first.count, 60);
  assert.equal(first.documents.length, 50);
  assert.equal(first.documents[0].title, "Column demo 59");
  assert.equal(first.documents[49].title, "Column demo 10");
  const second = await snapshot("docs", {
    category: "Column Regression",
    sort: "title",
    order: "desc",
    page: "1",
  });
  assert.equal(second.documents.length, 10);
  assert.equal(second.documents[0].title, "Column demo 09");
  const filtered = await snapshot("docs", {
    category: "Column Reg",
    title: "demo 5",
    creator: "Admin",
    from: "2026-09-01",
    to: "2026-09-01",
    sort: "date",
    order: "asc",
  });
  assert.equal(filtered.count, 5);
  assert.ok(
    filtered.documents.every(
      (d: any) => d.title.includes("demo 5") && d.date === "2026-09-01",
    ),
  );
  await assert.rejects(
    snapshot("docs", { sort: "body; drop table", order: "asc" }),
    /Sort/,
  );
});
await test("relational contacts store one row, detach independently and reject stale shared edits", async () => {
  await asUser(admin);
  const contact = {
    id: randomUUID(),
    name: "Relational shared fixture",
    phone: "",
    email: "relational@example.test",
    role: "Vendor",
    organization: "Fictional",
    note: "Shared",
  };
  const a = await cmd("create_journey", { ...leadData, pic: admin });
  const b = await cmd("create_journey", { ...leadData, pic: admin });
  await cmd("content", { contacts: [contact] }, a, 1);
  await cmd("content", { contacts: [contact] }, b, 1);
  assert.equal(
    (await db.query("select id from public.contacts where id=$1", [contact.id]))
      .rows.length,
    1,
  );
  assert.equal(
    (
      await db.query(
        "select * from public.journey_contacts where contact_id=$1",
        [contact.id],
      )
    ).rows.length,
    2,
  );
  assert.deepEqual(
    (
      await db.query<{ data: any }>(
        "select data from public.journeys where id=$1",
        [a],
      )
    ).rows[0].data.contacts,
    [],
  );
  const stale = (await snapshot("sales", {}, b)).journeys[0];
  const canonical = (await snapshot("docs")).contactDirectory.find(
    (c: any) => c.id === contact.id,
  );
  await cmd(
    "edit_contact",
    { contact: { ...contact, note: "Changed once" } },
    contact.id,
    canonical.version,
  );
  assert.equal(
    (await snapshot("sales", {}, b)).journeys[0].contacts[0].note,
    "Changed once",
  );
  await assert.rejects(
    cmd("content", { contacts: stale.contacts }, b, stale.version),
    /berubah/,
  );
  const fresh = (await snapshot("sales", {}, a)).journeys[0];
  await cmd("content", { contacts: [] }, a, fresh.version);
  assert.equal((await snapshot("sales", {}, a)).journeys[0].contacts.length, 0);
  assert.equal(
    (await snapshot("sales", {}, b)).journeys[0].contacts[0].id,
    contact.id,
  );
  assert.equal(
    (await db.query("select id from public.contacts where id=$1", [contact.id]))
      .rows.length,
    1,
  );
  await assert.rejects(
    db.query("delete from public.contacts where id=$1", [contact.id]),
  );
  const remaining = (await snapshot("docs")).contactDirectory.find(
    (c: any) => c.id === contact.id,
  );
  await assert.rejects(
    cmd("delete_contacts", {
      records: [
        { id: contact.id, version: remaining.version },
        { id: randomUUID(), version: 1 },
      ],
    }),
  );
  assert.equal(
    (await db.query("select id from public.contacts where id=$1", [contact.id]))
      .rows.length,
    1,
  );
  await cmd("delete_contacts", {
    records: [{ id: contact.id, version: remaining.version }],
  });
  assert.equal((await snapshot("sales", {}, b)).journeys[0].contacts.length, 0);
});
await test("relational references reject another workspace and public links cannot alter shared contacts", async () => {
  await asUser(admin);
  const j = (await snapshot("trips", {}, trip)).journeys[0];
  const contact = {
    id: randomUUID(),
    name: "Bearer shared fixture",
    phone: "",
    email: "bearer@example.test",
    role: "Vendor",
    organization: "Fixture",
    note: "Original",
  };
  await cmd("content", { contacts: [contact] }, trip, j.version);
  const source = await cmd("create_journey", { ...leadData, pic: admin });
  await cmd("content", { contacts: [contact] }, source, 1);
  const token = "9".repeat(64);
  await manageLive("create", token);
  await anonymous();
  const state = await liveRead(token);
  await assert.rejects(
    liveWrite(
      "content",
      { contacts: [{ ...contact, note: "Public overwrite" }] },
      trip,
      state.journey.version,
      token,
    ),
    /Internal/,
  );
  await asUser(admin);
  assert.equal(
    (await snapshot("sales", {}, source)).journeys[0].contacts[0].note,
    "Original",
  );
  await db.exec("reset role");
  const otherW = randomUUID();
  await db.query(
    "insert into public.workspaces(id,name) values($1,'Other contact workspace')",
    [otherW],
  );
  const other = randomUUID();
  await db.query(
    "insert into public.contacts(id,workspace_id,name) values($1,$2,'Foreign contact')",
    [other, otherW],
  );
  await assert.rejects(
    db.query(
      "insert into public.journey_contacts(workspace_id,journey_id,contact_id,position) values($1,$2,$3,0)",
      [w, source, other],
    ),
  );
  await asUser(admin);
  const fresh = (await snapshot("sales", {}, source)).journeys[0];
  await assert.rejects(
    cmd(
      "content",
      { contacts: [{ ...contact, id: other, name: "Foreign contact" }] },
      source,
      fresh.version,
    ),
    /tersedia/,
  );
});
await test("contact reset removes old live and snapshot data, links every journey and preserves business records", async () => {
  await db.exec("reset role");
  const before = (
    await db.query<{ n: number }>(
      "select count(*)::int n from public.journeys where workspace_id=$1",
      [w],
    )
  ).rows[0].n;
  const txBefore = (
    await db.query<{ n: number }>(
      "select count(*)::int n from public.transactions",
    )
  ).rows[0].n;
  await db.exec(await readFile("supabase/reset-contacts.sql", "utf8"));
  const counts = (
    await db.query<{
      contacts: number;
      links: number;
      parents: number;
      old: number;
      snapshots: number;
    }>(
      `select
   (select count(*)::int from public.contacts where workspace_id=$1) contacts,
   (select count(*)::int from public.journey_contacts where workspace_id=$1) links,
   (select count(distinct journey_id)::int from public.journey_contacts where workspace_id=$1) parents,
   (select count(*)::int from public.contacts where workspace_id=$1 and email not like '%@travel-os.example.test') old,
   (select count(*)::int from private.contact_share_links where workspace_id=$1 and (payload->'contacts'<>'[]'::jsonb or revoked_at is null)) snapshots`,
      [w],
    )
  ).rows[0];
  assert.deepEqual(counts, {
    contacts: 24,
    links: before * 3,
    parents: before,
    old: 0,
    snapshots: 0,
  });
  assert.equal(
    (
      await db.query<{ n: number }>(
        "select count(*)::int n from public.transactions",
      )
    ).rows[0].n,
    txBefore,
  );
  assert.equal(
    (
      await db.query<{ n: number }>(
        "select count(*)::int n from public.contacts where name='Foreign contact'",
      )
    ).rows[0].n,
    1,
  );
});
await test("trip board sorting and combined filters apply before pagination", async () => {
  await asUser(admin);
  const stage = (await snapshot("trips")).tripStages.find(
    (s: any) => s.active && s.semantic === "open",
  ).id;
  const ids: string[] = [];
  for (let i = 0; i < 55; i++) {
    ids.push(
      await cmd("create_journey", {
        kind: "trip",
        name: `Sort fixture ${String(i).padStart(2, "0")}`,
        client: "Trip sorting fixture",
        pic: admin,
        people: [admin],
        stage,
        start: `2100-${String(1 + Math.floor(i / 28)).padStart(2, "0")}-${String(1 + (i % 28)).padStart(2, "0")}`,
        end: `2100-${String(1 + Math.floor(i / 28)).padStart(2, "0")}-${String(1 + (i % 28)).padStart(2, "0")}`,
        guests: 2,
        quote: "100",
      }),
    );
  }
  const f = { search: "Trip sorting fixture" };
  let s = await snapshot("trips", f);
  assert.equal(s.count, 55);
  assert.equal(s.journeys.length, 50);
  assert.equal(s.journeys[0].id, ids[0]);
  assert.equal(s.journeys[49].id, ids[49]);
  s = await snapshot("trips", { ...f, page: "1" });
  assert.deepEqual(
    s.journeys.map((j: any) => j.id),
    ids.slice(50),
  );
  for (const trip_sort of ["latest", "name_desc"]) {
    s = await snapshot("trips", { ...f, trip_sort });
    assert.equal(s.journeys[0].id, ids[54]);
  }
  s = await snapshot("trips", { ...f, trip_sort: "name_asc" });
  assert.equal(s.journeys[0].id, ids[0]);
  s = await snapshot("trips", {
    ...f,
    trip_stage: stage,
    departure_from: "2100-01-01",
    departure_to: "2100-01-01",
    pic: admin,
  });
  assert.equal(s.count, 1);
  assert.equal(s.journeys[0].id, ids[0]);
  s = await snapshot("trips", { ...f, trip_stage: "missing-stage" });
  assert.equal(s.count, 0);
  assert.deepEqual(s.journeys, []);
  // List filters never make an authorized record disappear when opened directly.
  s = await snapshot(
    "trips",
    { trip_stage: "missing-stage", departure_from: "2200-01-01" },
    ids[0],
  );
  assert.equal(s.journeys[0].id, ids[0]);
  const today = (
    await db.query<{ day: string }>("select current_date::text as day")
  ).rows[0].day;
  const extra = async (name: string, start: string, end: string) =>
    cmd("create_journey", {
      kind: "trip",
      name,
      client: "Trip sorting fixture",
      pic: admin,
      people: [admin],
      stage,
      start,
      end,
      guests: 2,
      quote: "100",
    });
  const past = await extra("Past sorting fixture", "2000-01-01", "2000-01-02");
  const ongoing = await extra("Ongoing sorting fixture", today, today);
  s = await snapshot("trips", f);
  assert.equal(s.journeys[0].id, ongoing);
  assert.equal(s.journeys[1].id, ids[0]);
  s = await snapshot("trips", { ...f, page: "1" });
  assert.equal(s.journeys.at(-1).id, past);
  await cmd(
    "board_move",
    { board: "trips", column: stage, order: [ids[54], ids[0]] },
    ids[54],
    1,
  );
  s = await snapshot("trips", { ...f, trip_sort: "manual" });
  assert.deepEqual(
    s.journeys.slice(0, 2).map((j: any) => j.id),
    [ids[54], ids[0]],
  );
  assert.equal(s.journeys.length, 50, "manual order applies before pagination");
  assert.deepEqual(s.boardOrders.trips[stage], [ids[54], ids[0]]);
  assert.equal(
    (await snapshot("trips", { ...f, trip_sort: "name_asc" })).journeys[0].id,
    ongoing,
  );
  await cmd(
    "board_move",
    { board: "trips", column: stage, order: [ids[1], ids[54]] },
    ids[1],
    1,
  );
  assert.deepEqual(
    (await snapshot("trips")).boardOrders.trips[stage],
    [ids[1], ids[54], ids[0]],
    "filtered reorder preserves other saved IDs",
  );
  assert.equal(
    (await snapshot("trips", f)).journeys[0].id,
    ids[1],
    "fresh requests default to the saved manual order",
  );
  await assert.rejects(
    cmd(
      "board_move",
      { board: "trips", column: stage, order: [ids[0], ids[0]] },
      ids[0],
      1,
    ),
  );
  await assert.rejects(
    cmd(
      "board_move",
      { board: "trips", column: stage, order: [ids[0]] },
      ids[0],
      999,
    ),
  );
  const targetStage = s.tripStages.find(
    (x: any) => x.active && x.semantic === "open" && x.id !== stage,
  ).id;
  await assert.rejects(
    cmd(
      "board_move",
      { board: "trips", column: targetStage, order: [ids[2], ids[0]] },
      ids[2],
      1,
    ),
  );
  assert.equal(
    (await snapshot("trips", {}, ids[2])).journeys[0].stage,
    stage,
    "invalid ordering rolls back the stage move",
  );
  await cmd(
    "board_move",
    { board: "trips", column: targetStage, order: [ids[2]] },
    ids[2],
    1,
  );
  assert.equal(
    (await snapshot("trips", {}, ids[2])).journeys[0].stage,
    targetStage,
  );
  await db.exec("reset role");
  const boardViewer = randomUUID();
  await db.query(
    "insert into auth.users(id,email) values($1,'board-viewer@example.test')",
    [boardViewer],
  );
  await db.query(
    'insert into public.memberships(id,workspace_id,name,email,role,status,privileges) values($1,$2,\'Board Viewer\',\'board-viewer@example.test\',\'member\',\'active\',\'{"sales":"none","trips":"view","finance":"none","docs":"none"}\')',
    [boardViewer, w],
  );
  await asUser(boardViewer);
  assert.deepEqual(
    (await snapshot("trips")).boardOrders,
    {},
    "ordering belongs to one user",
  );
  await assert.rejects(
    cmd(
      "board_move",
      { board: "trips", column: stage, order: [ids[0]] },
      ids[0],
      1,
    ),
  );
  await anonymous();
  await assert.rejects(
    cmd(
      "board_move",
      { board: "trips", column: stage, order: [ids[0]] },
      ids[0],
      1,
    ),
  );
  await asUser(admin);
});
await test("task Kanban order survives fresh snapshots, filters and a status move", async () => {
  await asUser(admin);
  const create = (title: string) =>
    cmd("create_task", {
      title,
      description: "",
      assignee: admin,
      context: "internal",
      due: "2100-01-01",
    });
  const first = await create("First order fixture"),
    second = await create("Second order fixture");
  await cmd(
    "board_move",
    { board: "tasks", column: "Assigned", order: [second, first] },
    second,
    1,
  );
  for (const filters of [{}, { from: "2100-01-01", to: "2100-01-01" }]) {
    const home = await snapshot("home", filters);
    assert.deepEqual(
      home.tasks
        .filter((t: any) => [first, second].includes(t.id))
        .map((t: any) => t.id),
      [second, first],
    );
    assert.deepEqual(home.boardOrders.tasks.Assigned, [second, first]);
  }
  await cmd(
    "board_move",
    { board: "tasks", column: "Doing", order: [second] },
    second,
    1,
  );
  assert.equal(
    (await snapshot("home")).tasks.find((t: any) => t.id === second).status,
    "Doing",
  );
  await asUser(sales);
  await assert.rejects(
    cmd(
      "board_move",
      { board: "tasks", column: "Assigned", order: [first] },
      first,
      1,
    ),
  );
  await asUser(admin);
});
await test("short share capabilities can be recovered, copied, edited and permanently revoked without losing history", async () => {
  await asUser(admin);
  // The surviving viewer link was created using a legacy hash-only URL.
  const legacy = (await manageLive("list", null)).links.find(
    (l: any) => l.id && l.expires_at && l.share_token === viewerToken,
  );
  assert.ok(legacy);
  const token = "bandung-2026-1234567890123456789012";
  const created = await manageLive("create", token, {
    overview: "view",
    contacts: "edit",
  });
  const list = await manageLive("list", null);
  assert.equal(
    list.links.find((l: any) => l.id === created.id).share_token,
    token,
  );
  assert.equal(
    list.links.find((l: any) => l.id === created.id).token_hash,
    undefined,
  );
  await anonymous();
  const shared = await liveRead(token);
  assert.equal(shared.journey.id, trip);
  assert.ok(!JSON.stringify(shared).includes("share_token"));
  await assert.rejects(manageLive("list", null));
  await assert.rejects(
    db.query("select share_token from private.trip_access_links"),
  );
  await liveWrite(
    "content",
    { contacts: shared.journey.contacts },
    trip,
    shared.journey.version,
    token,
  );
  await asUser(admin);
  const nextToken = "trip-abcdefghijklmnopqrstuv";
  const next = await manageLive(
    "regenerate",
    nextToken,
    { overview: "view" },
    created.id,
    1,
  );
  assert.ok(
    !(await manageLive("list", null)).links.some(
      (l: any) => l.id === created.id,
    ),
  );
  await anonymous();
  await assert.rejects(liveRead(token));
  await liveRead(nextToken);
  await asUser(admin);
  await manageLive("revoke", null, { overview: "view" }, next.id, 1);
  await anonymous();
  await assert.rejects(liveRead(nextToken));

  await asUser(admin);
  const doc = (await snapshot("docs")).documents[0];
  for (const kind of ["doc", "contacts"]) {
    const short = `${kind}-1234567890123456789012`;
    const manage = async (a: string, id: string | null = null) =>
      (
        await db.query<{ r: any }>(
          kind === "doc"
            ? "select public.app_doc_share_manage($1,$2,$3,$4,$5,7) r"
            : "select public.app_contacts_share_manage($1,$2,$3,7) r",
          kind === "doc" ? [a, doc.id, id, doc.version, short] : [a, id, short],
        )
      ).rows[0].r;
    const link = await manage("create");
    assert.equal(
      (await manage("list")).links.find((l: any) => l.id === link.id)
        .share_token,
      short,
    );
    await anonymous();
    assert.ok(
      (
        await db.query<{ r: any }>("select public.app_share_read($1) r", [
          short,
        ])
      ).rows[0].r,
    );
    await assert.rejects(manage("list"));
    await asUser(admin);
    await manage("revoke", link.id);
    assert.ok(!(await manage("list")).links.some((l: any) => l.id === link.id));
    await anonymous();
    assert.equal(
      (
        await db.query<{ r: any }>("select public.app_share_read($1) r", [
          short,
        ])
      ).rows[0].r,
      null,
    );
    await asUser(admin);
  }
});
await test("individual note links expose one saved note and can be revoked independently", async () => {
  type Link = { moduleSlug: string; noteSlug: string; key: string };
  type PublicNote = { title: string; body: string };
  const manage = async (action: string, journeyId: string, noteId: string) =>
    (
      await db.query<{ result: Link | null }>(
        "select public.app_note_share_manage($1,$2,$3) result",
        [action, journeyId, noteId],
      )
    ).rows[0].result;
  const read = async ({ moduleSlug, noteSlug, key }: Link) =>
    (
      await db.query<{ result: PublicNote | null }>(
        "select public.app_note_share_read($1,$2,$3) result",
        [moduleSlug, noteSlug, key],
      )
    ).rows[0].result;
  const editor = randomUUID();
  const viewer = randomUUID();
  await db.exec("reset role");
  for (const [id, access] of [[editor, "edit"], [viewer, "view"]] as const) {
    const email = `note-${access}@example.test`;
    await db.query("insert into auth.users(id,email) values($1,$2)", [id, email]);
    await db.query(
      "insert into public.memberships(id,workspace_id,name,email,role,status,privileges) values($1,$2,$3,$4,'member','active',$5)",
      [id, w, `Note ${access}`, email, JSON.stringify({ sales: access, trips: access, finance: "none" })],
    );
  }
  for (const [kind, view] of [
    ["trip", "trips"],
    ["lead", "sales"],
  ] as const) {
    await asUser(admin);
    const journeyId = await cmd("create_journey", {
      ...leadData,
      kind,
      stage: kind === "trip" ? "Planned" : "Drafts",
      start: "2027-01-10",
      end: "2027-01-12",
      name: "İstanbul Brief",
      pic: editor,
      people: [editor],
    });
    const record = (await snapshot(view, {}, journeyId)).journeys[0];
    const note = {
      id: record.notes[0].id,
      title: "Hôtel & Details",
      body: "Public body",
    };
    const sibling = { ...note, id: randomUUID(), body: "Separate note" };
    await cmd("content", { notes: [note, sibling] }, journeyId, record.version);

    await asUser(viewer);
    await assert.rejects(manage("status", journeyId, note.id), { code: "42501" });
    await assert.rejects(manage("create", journeyId, note.id), { code: "42501" });
    await asUser(editor);
    assert.equal(await manage("status", journeyId, note.id), null);
    const link = (await manage("create", journeyId, note.id))!;
    const other = (await manage("create", journeyId, sibling.id))!;
    assert.equal(link.moduleSlug, "istanbul-brief");
    assert.equal(link.noteSlug, "hotel-details");
    assert.match(link.key, /^[A-Za-z0-9_-]{5}$/);
    assert.match(other.key, /^[A-Za-z0-9_-]{5}$/);
    assert.equal(other.noteSlug, link.noteSlug);
    assert.notEqual(link.key, other.key);
    assert.deepEqual(await manage("create", journeyId, note.id), link);
    assert.deepEqual(await manage("status", journeyId, note.id), link);

    await anonymous();
    await assert.rejects(db.query("select * from private.note_share_links"));
    await assert.rejects(manage("revoke", journeyId, note.id), { code: "42501" });
    assert.equal(await read({ ...link, key: "" }), null);
    assert.equal(await read({ ...link, noteSlug: "another-title" }), null);
    assert.deepEqual(await read(link), { title: note.title, body: note.body });
    assert.deepEqual(await read(other), {
      title: sibling.title,
      body: sibling.body,
    });

    await asUser(editor);
    const updated = { ...note, title: "New title", body: "Latest saved body" };
    await cmd(
      "content",
      { notes: [updated, sibling] },
      journeyId,
      record.version + 1,
    );
    await anonymous();
    assert.deepEqual(await read(link), { title: updated.title, body: updated.body });
    await asUser(editor);
    await manage("revoke", journeyId, note.id);
    assert.equal(await manage("status", journeyId, note.id), null);
    const replacement = (await manage("create", journeyId, note.id))!;
    assert.notEqual(replacement.key, link.key);
    await cmd("content", { notes: [updated] }, journeyId, record.version + 2);
    await cmd(
      "content",
      { notes: [updated, sibling] },
      journeyId,
      record.version + 3,
    );

    await anonymous();
    assert.equal(await read(link), null);
    assert.equal(await read(other), null);
    assert.deepEqual(await read(replacement), {
      title: updated.title,
      body: updated.body,
    });
  }
});
await test(
  "MCP OAuth 2.1 storage, service_role RPCs, admin personal task assignment, and MCP audit tagging",
  async () => {
    // 1. Authenticated/anon cannot call service_role MCP RPCs directly
    await asUser(admin);
    await assert.rejects(() =>
      db.query("select public.mcp_snapshot($1, 'Claude', 'home', '{}', null)", [
        admin,
      ]),
    );
    await assert.rejects(() =>
      db.query("select * from private.oauth_tokens"),
    );

    // 2. service_role registers OAuth client, issues code, exchanges/stores token, verifies & rotates
    await db.exec("reset role; set role service_role");
    const reg = await db.query<{ r: { client_id: string; client_name: string } }>(
      "select public.mcp_oauth_register_client($1, $2, $3::text[]) as r",
      ["tos_client_test123", "Claude Desktop", ["https://claude.ai/cb"]],
    );
    assert.equal(reg.rows[0].r.client_name, "Claude Desktop");

    await db.query(
      "select public.mcp_oauth_create_code($1, $2, $3, $4, $5, 'mcp', null, 300)",
      [
        "code_hash_1",
        "tos_client_test123",
        admin,
        "https://claude.ai/cb",
        "challenge_abc_123",
      ],
    );
    const consumed = await db.query<{ r: { user_id: string } | null }>(
      "select public.mcp_oauth_consume_code($1, $2, $3) as r",
      ["code_hash_1", "tos_client_test123", "https://claude.ai/cb"],
    );
    assert.equal(consumed.rows[0].r?.user_id, admin);
    // Single-use code cannot be consumed twice
    const reused = await db.query<{ r: unknown }>(
      "select public.mcp_oauth_consume_code($1, $2, $3) as r",
      ["code_hash_1", "tos_client_test123", "https://claude.ai/cb"],
    );
    assert.equal(reused.rows[0].r, null);

    const stored = await db.query<{ id: string }>(
      "select public.mcp_oauth_store_token($1, $2, $3, $4, 'mcp', null, 3600, 86400) as id",
      ["at_hash_1", "rt_hash_1", "tos_client_test123", admin],
    );
    const tokenId = stored.rows[0].id;
    const verified = await db.query<{
      r: { user_id: string; client_name: string } | null;
    }>("select public.mcp_oauth_verify_access($1) as r", ["at_hash_1"]);
    assert.equal(verified.rows[0].r?.user_id, admin);
    assert.equal(verified.rows[0].r?.client_name, "Claude Desktop");

    // 3. Admin creates personal ('internal') task for sales via mcp_command
    const createdTask = await db.query<{ id: string }>(
      "select public.mcp_command($1, $2, $3::jsonb) as id",
      [
        admin,
        "Claude Desktop",
        JSON.stringify({
          action: "create_task",
          data: {
            title: "MCP Personal Task for Sales",
            description: "Assigned by admin via MCP",
            context: "internal",
            parent: null,
            assignee: sales,
            due: "2026-12-31",
          },
        }),
      ],
    );
    const personalTaskId = createdTask.rows[0].id;
    assert.ok(personalTaskId);

    // 4. Audit log is automatically tagged with source="mcp" and client="Claude Desktop"
    const auditSnap = await db.query<{
      s: { audit: Array<{ entity: string; action: string; metadata: Record<string, unknown> }> };
    }>("select public.mcp_snapshot($1, $2, 'audit', '{}'::jsonb, null) as s", [
      admin,
      "Claude Desktop",
    ]);
    const auditRow = auditSnap.rows[0].s.audit.find(
      (e) => e.entity === personalTaskId && e.action === "create_task",
    );
    assert.ok(auditRow);
    assert.equal(auditRow.metadata.source, "mcp");
    assert.equal(auditRow.metadata.client, "Claude Desktop");
    assert.equal(auditRow.metadata.assigned_by_admin, true);

    // 5. Non-admin CANNOT assign personal task to another user via mcp_command
    await assert.rejects(() =>
      db.query("select public.mcp_command($1, $2, $3::jsonb)", [
        sales,
        "Claude Desktop",
        JSON.stringify({
          action: "create_task",
          data: {
            title: "Unauthorized personal task",
            context: "internal",
            parent: null,
            assignee: trips,
          },
        }),
      ]),
    );

    // 6. User-scoped list_oauth_connections and revoke_oauth_connection
    await asUser(sales);
    const salesConns = await db.query<{ r: unknown[] }>(
      "select public.list_oauth_connections() as r",
    );
    assert.equal(salesConns.rows[0].r.length, 0);
    const salesRevoke = await db.query<{ r: boolean }>(
      "select public.revoke_oauth_connection($1) as r",
      [tokenId],
    );
    assert.equal(salesRevoke.rows[0].r, false);

    await asUser(admin);
    const adminConns = await db.query<{ r: Array<{ id: string; client_name: string }> }>(
      "select public.list_oauth_connections() as r",
    );
    assert.equal(adminConns.rows[0].r.length, 1);
    assert.equal(adminConns.rows[0].r[0].client_name, "Claude Desktop");
    const adminRevoke = await db.query<{ r: boolean }>(
      "select public.revoke_oauth_connection($1) as r",
      [tokenId],
    );
    assert.equal(adminRevoke.rows[0].r, true);

    await db.exec("reset role; set role service_role");
    const afterRevoke = await db.query<{ r: unknown }>(
      "select public.mcp_oauth_verify_access($1) as r",
      ["at_hash_1"],
    );
    assert.equal(afterRevoke.rows[0].r, null);
  },
);
console.log(
  `Database regression: ${passed} scenarios passed (embedded PostgreSQL; hosted Auth/email/concurrency remain separate gates).`,
);
await db.close();
await import("./test-refinements-migration");
await import("./test-contacts-migration");
await import("./test-share-migration");
await import("./test-kanban-migration");
