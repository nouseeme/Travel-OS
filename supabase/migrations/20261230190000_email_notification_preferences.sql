-- Prerequisite: 20261028084809_kanban_manual_order.sql and earlier migrations.
-- Adds per-user email notification preferences to public.user_preferences
-- (owner-only RLS policy already enforced on user_preferences).
alter table public.user_preferences
  add column if not exists email_notifications jsonb not null
    default '{"task":true,"journey":true,"finance":true}'::jsonb
  check (
    jsonb_typeof(email_notifications) = 'object'
    and jsonb_typeof(email_notifications->'task') = 'boolean'
    and jsonb_typeof(email_notifications->'journey') = 'boolean'
    and jsonb_typeof(email_notifications->'finance') = 'boolean'
  );

alter function private.command(jsonb) rename to command_before_email_prefs;
create function private.command(c jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare
  m public.memberships;
  d jsonb := c->'data';
  prefs jsonb;
begin
  if c->>'action' is distinct from 'save_notification_preferences' then
    return private.command_before_email_prefs(c);
  end if;
  m := private.me();
  if m.id is null then
    raise exception 'Akses ditolak' using errcode='42501';
  end if;
  if jsonb_typeof(d) is distinct from 'object'
    or jsonb_typeof(d->'task') is distinct from 'boolean'
    or jsonb_typeof(d->'journey') is distinct from 'boolean'
    or jsonb_typeof(d->'finance') is distinct from 'boolean' then
    raise exception 'Preferensi notifikasi tidak valid';
  end if;
  prefs := jsonb_build_object(
    'task', (d->'task')::boolean,
    'journey', (d->'journey')::boolean,
    'finance', (d->'finance')::boolean
  );
  insert into public.user_preferences(user_id, email_notifications)
  values (m.id, prefs)
  on conflict (user_id) do update
    set email_notifications = excluded.email_notifications;
  return m.id;
end$$;

alter function private.snapshot(text, jsonb, uuid) rename to snapshot_before_email_prefs;
create function private.snapshot(view_name text, filters jsonb, record_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  s jsonb;
  m public.memberships;
begin
  s := private.snapshot_before_email_prefs(view_name, filters, record_id);
  m := private.me();
  return s || jsonb_build_object(
    'notificationPreferences',
    coalesce(
      (select email_notifications from public.user_preferences where user_id = m.id),
      '{"task":true,"journey":true,"finance":true}'::jsonb
    )
  );
end$$;

create or replace function public.app_command(command jsonb) returns uuid
language sql security invoker set search_path='' as $$select private.command(command)$$;

create or replace function public.app_snapshot(view_name text, filters jsonb default '{}', record_id uuid default null) returns jsonb
language sql security invoker set search_path='' as $$select private.snapshot(view_name, filters, record_id)$$;

revoke all on function private.command_before_email_prefs(jsonb), private.command(jsonb), private.snapshot_before_email_prefs(text, jsonb, uuid), private.snapshot(text, jsonb, uuid) from public, anon, authenticated;
grant execute on function private.command(jsonb), private.snapshot(text, jsonb, uuid) to authenticated;
notify pgrst, 'reload schema';
