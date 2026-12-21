-- Raise note, internal doc, and note template body limits from 50,000 to 250,000 characters
-- so rich BlockNote JSON payloads (e.g. full Minutes of Meeting with tables and checklists)
-- can be saved reliably without hitting the legacy Markdown-only 50k limit.

do $$
declare
  c record;
  fn regprocedure;
  original text;
  updated text;
begin
  for c in
    select conname
    from pg_constraint
    where conrelid = 'public.internal_docs'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) like '%body%'
  loop
    execute format('alter table public.internal_docs drop constraint %I', c.conname);
  end loop;

  alter table public.internal_docs
    add constraint internal_docs_body_length check (length(body) <= 250000);

  for fn in
    select unnest(array[
      'private.validate_journey(uuid,text,jsonb)'::regprocedure,
      'private.validate_shared_content(jsonb)'::regprocedure,
      'private.command_p1(jsonb)'::regprocedure
    ])
  loop
    original := pg_get_functiondef(fn);
    updated := replace(original, '>50000', '>250000');
    if updated is distinct from original then
      execute updated;
    end if;
  end loop;
end
$$;

notify pgrst, 'reload schema';
