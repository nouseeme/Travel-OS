-- Prerequisite: 20261230190000_email_notification_preferences.sql and earlier migrations.
-- Adds self-hosted OAuth 2.1 storage (DCR clients, PKCE auth codes, hashed access/refresh tokens),
-- automatic MCP audit log tagging, service_role MCP execution wrappers, and user-scoped connection management.

create table private.oauth_clients (
  client_id text primary key,
  client_name text not null,
  redirect_uris text[] not null,
  created_at timestamptz not null default now()
);

create table private.oauth_codes (
  code_hash text primary key,
  client_id text not null references private.oauth_clients(client_id) on delete cascade,
  user_id uuid not null references public.memberships(id) on delete cascade,
  redirect_uri text not null,
  code_challenge text not null,
  scope text not null default 'mcp',
  resource text,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

create table private.oauth_tokens (
  id uuid primary key default gen_random_uuid(),
  access_token_hash text not null unique,
  refresh_token_hash text unique,
  client_id text not null references private.oauth_clients(client_id) on delete cascade,
  user_id uuid not null references public.memberships(id) on delete cascade,
  scope text not null default 'mcp',
  resource text,
  expires_at timestamptz not null,
  refresh_expires_at timestamptz not null,
  revoked_at timestamptz,
  last_used_at timestamptz,
  created_at timestamptz not null default now()
);

create index oauth_codes_user_idx on private.oauth_codes (user_id);
create index oauth_codes_expires_idx on private.oauth_codes (expires_at);
create index oauth_tokens_user_active_idx on private.oauth_tokens (user_id, created_at desc) where revoked_at is null;
create index oauth_tokens_client_idx on private.oauth_tokens (client_id);

alter table private.oauth_clients enable row level security;
alter table private.oauth_codes enable row level security;
alter table private.oauth_tokens enable row level security;

revoke all on table private.oauth_clients, private.oauth_codes, private.oauth_tokens from public, anon, authenticated;

-- Automatically tag audit_events inserted during an MCP transaction.
create function private.tag_mcp_audit_event() returns trigger
language plpgsql set search_path = '' as $$
declare
  src text := nullif(current_setting('app.audit_source', true), '');
  cli text := nullif(current_setting('app.audit_client', true), '');
begin
  if src = 'mcp' then
    new.metadata := coalesce(new.metadata, '{}'::jsonb) ||
      jsonb_strip_nulls(jsonb_build_object('source', 'mcp', 'client', cli));
  end if;
  return new;
end$$;

create trigger trg_tag_mcp_audit_event
before insert on private.audit_events
for each row execute function private.tag_mcp_audit_event();

-- Transaction-local user impersonation helper for MCP RPC wrappers.
create function private.mcp_set_context(p_user_id uuid, p_client_name text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (
    select 1 from public.memberships m
    where m.id = p_user_id and m.status = 'active'
  ) then
    raise exception 'Membership tidak aktif atau tidak ditemukan.' using errcode = '42501';
  end if;
  perform set_config('request.jwt.claim.sub', p_user_id::text, true);
  perform set_config(
    'request.jwt.claims',
    jsonb_build_object('sub', p_user_id::text, 'role', 'authenticated')::text,
    true
  );
  perform set_config('app.audit_source', 'mcp', true);
  perform set_config('app.audit_client', coalesce(nullif(trim(p_client_name), ''), ''), true);
end$$;

-- =============================================================================
-- OAuth 2.1 management RPCs (service_role only)
-- =============================================================================

create function public.mcp_oauth_register_client(
  p_client_id text,
  p_client_name text,
  p_redirect_uris text[]
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  rec private.oauth_clients;
begin
  if coalesce(length(trim(p_client_id)), 0) < 8
    or coalesce(length(trim(p_client_name)), 0) = 0
    or coalesce(array_length(p_redirect_uris, 1), 0) = 0 then
    raise exception 'Client registration tidak valid.';
  end if;
  insert into private.oauth_clients (client_id, client_name, redirect_uris)
  values (trim(p_client_id), left(trim(p_client_name), 120), p_redirect_uris)
  returning * into rec;
  return jsonb_build_object(
    'client_id', rec.client_id,
    'client_name', rec.client_name,
    'redirect_uris', rec.redirect_uris,
    'created_at', rec.created_at
  );
end$$;

create function public.mcp_oauth_get_client(p_client_id text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  rec private.oauth_clients;
begin
  select * into rec from private.oauth_clients where client_id = p_client_id;
  if rec.client_id is null then
    return null;
  end if;
  return jsonb_build_object(
    'client_id', rec.client_id,
    'client_name', rec.client_name,
    'redirect_uris', rec.redirect_uris,
    'created_at', rec.created_at
  );
end$$;

create function public.mcp_oauth_create_code(
  p_code_hash text,
  p_client_id text,
  p_user_id uuid,
  p_redirect_uri text,
  p_code_challenge text,
  p_scope text default 'mcp',
  p_resource text default null,
  p_ttl_seconds integer default 300
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  c private.oauth_clients;
begin
  select * into c from private.oauth_clients where client_id = p_client_id;
  if c.client_id is null or not (p_redirect_uri = any(c.redirect_uris)) then
    raise exception 'OAuth client atau redirect_uri tidak valid.';
  end if;
  if not exists (
    select 1 from public.memberships m where m.id = p_user_id and m.status = 'active'
  ) then
    raise exception 'Membership tidak aktif.' using errcode = '42501';
  end if;
  delete from private.oauth_codes where expires_at < now() - interval '1 hour';
  insert into private.oauth_codes (
    code_hash, client_id, user_id, redirect_uri, code_challenge, scope, resource, expires_at
  ) values (
    p_code_hash,
    p_client_id,
    p_user_id,
    p_redirect_uri,
    p_code_challenge,
    coalesce(nullif(trim(p_scope), ''), 'mcp'),
    nullif(trim(coalesce(p_resource, '')), ''),
    now() + make_interval(secs => greatest(30, least(p_ttl_seconds, 600)))
  );
end$$;

create function public.mcp_oauth_consume_code(
  p_code_hash text,
  p_client_id text,
  p_redirect_uri text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  rec private.oauth_codes;
begin
  select * into rec from private.oauth_codes where code_hash = p_code_hash for update;
  if rec.code_hash is null
    or rec.used_at is not null
    or rec.expires_at < now()
    or rec.client_id is distinct from p_client_id
    or rec.redirect_uri is distinct from p_redirect_uri then
    return null;
  end if;
  update private.oauth_codes set used_at = now() where code_hash = p_code_hash;
  return jsonb_build_object(
    'client_id', rec.client_id,
    'user_id', rec.user_id,
    'code_challenge', rec.code_challenge,
    'scope', rec.scope,
    'resource', rec.resource
  );
end$$;

create function public.mcp_oauth_store_token(
  p_access_token_hash text,
  p_refresh_token_hash text,
  p_client_id text,
  p_user_id uuid,
  p_scope text default 'mcp',
  p_resource text default null,
  p_access_ttl_seconds integer default 3600,
  p_refresh_ttl_seconds integer default 2592000
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if not exists (
    select 1 from public.memberships m where m.id = p_user_id and m.status = 'active'
  ) then
    raise exception 'Membership tidak aktif.' using errcode = '42501';
  end if;
  insert into private.oauth_tokens (
    access_token_hash,
    refresh_token_hash,
    client_id,
    user_id,
    scope,
    resource,
    expires_at,
    refresh_expires_at
  ) values (
    p_access_token_hash,
    p_refresh_token_hash,
    p_client_id,
    p_user_id,
    coalesce(nullif(trim(p_scope), ''), 'mcp'),
    nullif(trim(coalesce(p_resource, '')), ''),
    now() + make_interval(secs => greatest(60, p_access_ttl_seconds)),
    now() + make_interval(secs => greatest(300, p_refresh_ttl_seconds))
  ) returning id into v_id;
  return v_id;
end$$;

create function public.mcp_oauth_rotate_refresh(
  p_old_refresh_hash text,
  p_client_id text,
  p_new_access_hash text,
  p_new_refresh_hash text,
  p_access_ttl_seconds integer default 3600,
  p_refresh_ttl_seconds integer default 2592000
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  rec private.oauth_tokens;
begin
  select * into rec
  from private.oauth_tokens
  where refresh_token_hash = p_old_refresh_hash
  for update;

  if rec.id is null
    or rec.revoked_at is not null
    or rec.refresh_expires_at < now()
    or (p_client_id is not null and p_client_id <> '' and rec.client_id is distinct from p_client_id) then
    return null;
  end if;

  if not exists (
    select 1 from public.memberships m where m.id = rec.user_id and m.status = 'active'
  ) then
    update private.oauth_tokens set revoked_at = now() where id = rec.id;
    return null;
  end if;

  update private.oauth_tokens
  set access_token_hash = p_new_access_hash,
      refresh_token_hash = p_new_refresh_hash,
      expires_at = now() + make_interval(secs => greatest(60, p_access_ttl_seconds)),
      refresh_expires_at = now() + make_interval(secs => greatest(300, p_refresh_ttl_seconds)),
      last_used_at = now()
  where id = rec.id;

  return jsonb_build_object(
    'id', rec.id,
    'user_id', rec.user_id,
    'client_id', rec.client_id,
    'scope', rec.scope,
    'resource', rec.resource
  );
end$$;

create function public.mcp_oauth_verify_access(p_access_token_hash text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  rec record;
begin
  select
    t.id,
    t.user_id,
    t.client_id,
    t.scope,
    t.resource,
    t.last_used_at,
    c.client_name,
    m.status as member_status
  into rec
  from private.oauth_tokens t
  join private.oauth_clients c on c.client_id = t.client_id
  join public.memberships m on m.id = t.user_id
  where t.access_token_hash = p_access_token_hash
    and t.revoked_at is null
    and t.expires_at > now();

  if rec.id is null or rec.member_status <> 'active' then
    return null;
  end if;

  if rec.last_used_at is null or rec.last_used_at < now() - interval '1 minute' then
    update private.oauth_tokens set last_used_at = now() where id = rec.id;
  end if;

  return jsonb_build_object(
    'token_id', rec.id,
    'user_id', rec.user_id,
    'client_id', rec.client_id,
    'client_name', rec.client_name,
    'scope', rec.scope,
    'resource', rec.resource
  );
end$$;

-- =============================================================================
-- MCP Execution RPC Wrappers (service_role only; enforce user role & RLS)
-- =============================================================================

create function public.mcp_snapshot(
  p_user_id uuid,
  p_client_name text,
  p_view text,
  p_filters jsonb default '{}',
  p_record_id uuid default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.mcp_set_context(p_user_id, p_client_name);
  return private.snapshot(p_view, coalesce(p_filters, '{}'::jsonb), p_record_id);
end$$;

create function public.mcp_command(
  p_user_id uuid,
  p_client_name text,
  p_command jsonb
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  m public.memberships;
  d jsonb := coalesce(p_command->'data', '{}'::jsonb);
  person uuid;
  task_title text;
  result uuid;
  nd jsonb;
begin
  perform private.mcp_set_context(p_user_id, p_client_name);

  -- Allow active admins via MCP to create personal ('internal') tasks for other active members
  -- while keeping existing Web UI app_command rules and non-admin restrictions untouched.
  if p_command->>'action' = 'create_task' and d->>'context' = 'internal' then
    m := private.me();
    person := nullif(d->>'assignee', '')::uuid;
    if m.role = 'admin' and person is not null and person is distinct from m.id then
      if nullif(d->>'parent', '') is not null then
        raise exception 'Internal task tidak boleh memiliki parent.' using errcode = '42501';
      end if;
      if not private.eligible(m.workspace_id, person, null) then
        raise exception 'Assignee tidak aktif di workspace.' using errcode = '42501';
      end if;
      task_title := trim(coalesce(d->>'title', ''));
      if length(task_title) = 0 or length(task_title) > 200 then
        raise exception 'Judul task wajib diisi (maks 200 karakter).';
      end if;
      perform private.assert_date(d->>'due', false);
      result := gen_random_uuid();
      nd := jsonb_build_object(
        'title', task_title,
        'description', coalesce(d->>'description', ''),
        'status', 'Assigned',
        'assignee', person,
        'due', coalesce(d->>'due', ''),
        'context', 'internal',
        'parent', null,
        'completed_at', null,
        'cancelled_at', null,
        'created_by', m.id
      );
      insert into public.tasks (id, workspace_id, data, parent, assignee)
      values (result, m.workspace_id, nd, null, person);
      insert into private.audit_events (workspace_id, actor, action, entity, metadata)
      values (
        m.workspace_id,
        m.id,
        'create_task',
        result::text,
        jsonb_build_object('assigned_by_admin', true, 'assignee', person)
      );
      return result;
    end if;
  end if;

  return private.command(p_command);
end$$;

create function public.mcp_update_invitation(
  p_user_id uuid,
  p_client_name text,
  p_invitation_id uuid,
  p_privileges jsonb,
  p_expected_version integer
) returns uuid
language plpgsql security definer set search_path = '' as $$
begin
  perform private.mcp_set_context(p_user_id, p_client_name);
  return private.invite_privilege(p_invitation_id, p_privileges, p_expected_version);
end$$;

create function public.mcp_insights(
  p_user_id uuid,
  p_client_name text,
  p_mode text,
  p_filters jsonb default '{}'
) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.mcp_set_context(p_user_id, p_client_name);
  return private.insights(p_mode, coalesce(p_filters, '{}'::jsonb));
end$$;

create function public.mcp_export(
  p_user_id uuid,
  p_client_name text,
  p_filters jsonb default '{}'
) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.mcp_set_context(p_user_id, p_client_name);
  return private.export_rows(coalesce(p_filters, '{}'::jsonb));
end$$;

create function public.mcp_share_manage(
  p_user_id uuid,
  p_client_name text,
  p_kind text,
  p_args jsonb
) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.mcp_set_context(p_user_id, p_client_name);
  if p_kind = 'trip' then
    return private.trip_share_manage(
      p_args->>'action_name',
      (p_args->>'trip_id')::uuid,
      nullif(p_args->>'link_id', '')::uuid,
      nullif(p_args->>'expected_version', '')::integer,
      coalesce(p_args->'permissions', '{}'::jsonb),
      nullif(p_args->>'raw_token', ''),
      coalesce(nullif(p_args->>'expiry_days', '')::integer, 7)
    );
  elsif p_kind = 'doc' then
    return private.doc_share_manage(
      p_args->>'action_name',
      (p_args->>'doc_id')::uuid,
      nullif(p_args->>'link_id', '')::uuid,
      nullif(p_args->>'expected_version', '')::integer,
      nullif(p_args->>'raw_token', ''),
      coalesce(nullif(p_args->>'expiry_days', '')::integer, 7)
    );
  elsif p_kind = 'directory' then
    return private.contacts_share_manage(
      p_args->>'action_name',
      nullif(p_args->>'link_id', '')::uuid,
      nullif(p_args->>'raw_token', ''),
      coalesce(nullif(p_args->>'expiry_days', '')::integer, 7)
    );
  elsif p_kind = 'note' then
    return private.note_share_manage(
      p_args->>'action_name',
      (p_args->>'parent_id')::uuid,
      (p_args->>'target_note_id')::uuid
    );
  else
    raise exception 'Jenis share tidak valid.';
  end if;
end$$;

-- =============================================================================
-- User-facing Connected AI Apps RPCs (authenticated; scoped to auth.uid())
-- =============================================================================

create function public.list_oauth_connections() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  m public.memberships;
begin
  m := private.me();
  if m.id is null then
    raise exception 'Akses ditolak' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'id', t.id,
        'client_id', t.client_id,
        'client_name', c.client_name,
        'scope', t.scope,
        'created_at', t.created_at,
        'last_used_at', t.last_used_at,
        'expires_at', t.refresh_expires_at
      ) order by coalesce(t.last_used_at, t.created_at) desc
    )
    from private.oauth_tokens t
    join private.oauth_clients c on c.client_id = t.client_id
    where t.user_id = m.id
      and t.revoked_at is null
      and t.refresh_expires_at > now()
  ), '[]'::jsonb);
end$$;

create function public.revoke_oauth_connection(p_token_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  m public.memberships;
  updated_count integer;
begin
  m := private.me();
  if m.id is null then
    raise exception 'Akses ditolak' using errcode = '42501';
  end if;
  update private.oauth_tokens
  set revoked_at = now()
  where id = p_token_id
    and user_id = m.id
    and revoked_at is null;
  get diagnostics updated_count = row_count;
  return updated_count > 0;
end$$;

-- Lock down grants strictly
revoke all on function
  private.tag_mcp_audit_event(),
  private.mcp_set_context(uuid, text),
  public.mcp_oauth_register_client(text, text, text[]),
  public.mcp_oauth_get_client(text),
  public.mcp_oauth_create_code(text, text, uuid, text, text, text, text, integer),
  public.mcp_oauth_consume_code(text, text, text),
  public.mcp_oauth_store_token(text, text, text, uuid, text, text, integer, integer),
  public.mcp_oauth_rotate_refresh(text, text, text, text, integer, integer),
  public.mcp_oauth_verify_access(text),
  public.mcp_snapshot(uuid, text, text, jsonb, uuid),
  public.mcp_command(uuid, text, jsonb),
  public.mcp_update_invitation(uuid, text, uuid, jsonb, integer),
  public.mcp_insights(uuid, text, text, jsonb),
  public.mcp_export(uuid, text, jsonb),
  public.mcp_share_manage(uuid, text, text, jsonb),
  public.list_oauth_connections(),
  public.revoke_oauth_connection(uuid)
from public, anon, authenticated;

grant execute on function
  public.mcp_oauth_register_client(text, text, text[]),
  public.mcp_oauth_get_client(text),
  public.mcp_oauth_create_code(text, text, uuid, text, text, text, text, integer),
  public.mcp_oauth_consume_code(text, text, text),
  public.mcp_oauth_store_token(text, text, text, uuid, text, text, integer, integer),
  public.mcp_oauth_rotate_refresh(text, text, text, text, integer, integer),
  public.mcp_oauth_verify_access(text),
  public.mcp_snapshot(uuid, text, text, jsonb, uuid),
  public.mcp_command(uuid, text, jsonb),
  public.mcp_update_invitation(uuid, text, uuid, jsonb, integer),
  public.mcp_insights(uuid, text, text, jsonb),
  public.mcp_export(uuid, text, jsonb),
  public.mcp_share_manage(uuid, text, text, jsonb)
to service_role;

grant execute on function
  public.list_oauth_connections(),
  public.revoke_oauth_connection(uuid)
to authenticated;

notify pgrst, 'reload schema';
