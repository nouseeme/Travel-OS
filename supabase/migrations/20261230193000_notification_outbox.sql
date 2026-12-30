-- Prerequisite: 20261230190000_email_notification_preferences.sql.
-- Adds 10-minute debounced notification outbox + self-arming/self-disarming pg_cron runner.
-- When no pending rows exist, no cron job stays scheduled and zero HTTP calls fire.

create table if not exists public.notification_outbox (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  recipient_id uuid not null references public.memberships(id) on delete cascade,
  category text not null check (category in ('task', 'journey', 'finance')),
  event_key text not null,
  dedupe_key text,
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  created_at timestamptz not null default now(),
  send_after timestamptz not null default (now() + interval '10 minutes'),
  locked_at timestamptz,
  sent_at timestamptz,
  attempts integer not null default 0,
  last_error text
);

alter table public.notification_outbox enable row level security;
revoke all on public.notification_outbox from public, anon, authenticated;

create index if not exists notification_outbox_pending_idx
  on public.notification_outbox (send_after, recipient_id)
  where sent_at is null;

create index if not exists notification_outbox_dedupe_idx
  on public.notification_outbox (dedupe_key, recipient_id)
  where sent_at is null and dedupe_key is not null;

create table if not exists private.notification_runner (
  id boolean primary key default true check (id = true),
  endpoint text not null,
  secret text not null,
  updated_at timestamptz not null default now()
);
revoke all on private.notification_runner from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_net') then
    create extension if not exists pg_net;
  end if;
end$$;

create or replace function private.unschedule_notification_flush() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.unschedule(jobid)
    from cron.job
    where jobname = 'travel-os-notification-flush';
  end if;
end$$;

create or replace function private.flush_notifications_tick() returns void
language plpgsql security definer set search_path = '' as $$
declare
  has_pending boolean;
  has_due boolean;
  cfg private.notification_runner;
begin
  select exists (
    select 1 from public.notification_outbox
    where sent_at is null and attempts < 3
  ) into has_pending;

  if not has_pending then
    perform private.unschedule_notification_flush();
    return;
  end if;

  select exists (
    select 1 from public.notification_outbox
    where sent_at is null
      and attempts < 3
      and send_after <= now()
      and (locked_at is null or locked_at < now() - interval '5 minutes')
  ) into has_due;

  if not has_due then
    return;
  end if;

  select * into cfg from private.notification_runner where id = true;
  if cfg.endpoint is null or cfg.secret is null then
    return;
  end if;

  if exists (select 1 from pg_namespace where nspname = 'net') then
    perform net.http_post(
      url := cfg.endpoint,
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer ' || cfg.secret
      ),
      body := '{}'::jsonb
    );
  end if;
end$$;

create or replace function public.arm_notification_flush(
  p_endpoint text,
  p_secret text
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  already_scheduled boolean := false;
begin
  if coalesce(length(trim(p_endpoint)), 0) = 0
    or coalesce(length(trim(p_secret)), 0) = 0 then
    return;
  end if;

  insert into private.notification_runner(id, endpoint, secret, updated_at)
  values (true, trim(p_endpoint), trim(p_secret), now())
  on conflict (id) do update
    set endpoint = excluded.endpoint,
        secret = excluded.secret,
        updated_at = excluded.updated_at;

  if exists (select 1 from pg_namespace where nspname = 'cron') then
    select exists (
      select 1 from cron.job where jobname = 'travel-os-notification-flush'
    ) into already_scheduled;

    if not already_scheduled then
      perform cron.schedule(
        'travel-os-notification-flush',
        '* * * * *',
        'select private.flush_notifications_tick();'
      );
    end if;
  end if;
end$$;

create or replace function public.disarm_notification_flush_if_empty() returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.notification_outbox
  where sent_at is not null and sent_at < now() - interval '7 days';

  if not exists (
    select 1 from public.notification_outbox
    where sent_at is null and attempts < 3
  ) then
    perform private.unschedule_notification_flush();
  end if;
end$$;

revoke all on function
  private.unschedule_notification_flush(),
  private.flush_notifications_tick(),
  public.arm_notification_flush(text, text),
  public.disarm_notification_flush_if_empty()
from public, anon, authenticated;

grant execute on function
  public.arm_notification_flush(text, text),
  public.disarm_notification_flush_if_empty()
to service_role;

notify pgrst, 'reload schema';
