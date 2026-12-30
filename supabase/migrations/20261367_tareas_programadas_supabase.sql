-- =====================================================================
-- REMHUB · Tareas programadas en Supabase (pg_cron + pg_net)
--
--   Vercel Hobby solo acepta tareas de una vez al día: con las de cada
--   hora y cada 10 minutos en vercel.json, todo despliegue fallaba.
--   Estas tres pasan a Supabase con la misma frecuencia y llaman a la
--   misma ruta de RemHub que llamaba Vercel (el código no cambia):
--     · remhub-offline-watch      cada hora     /api/notify/offline-watch
--     · remhub-publish-reminders  cada hora     /api/push/publish-reminders
--     · remhub-demo-reset         cada 10 min   /api/demo/reset
--   Las diarias y la mensual siguen en vercel.json (Hobby las permite).
--   Lista completa: docs/TAREAS_PROGRAMADAS.md.
--
--   La llave es la misma CRON_SECRET de Vercel, guardada cifrada en
--   Supabase Vault con el nombre «remhub_cron_secret». Se crea aparte,
--   en el editor SQL, y nunca va en este archivo:
--     select vault.create_secret('<CRON_SECRET>', 'remhub_cron_secret', 'Tareas programadas de RemHub');
--   Revisar cómo van:  select * from remhub_cron.estado;
--
-- No borra datos. Es idempotente: se puede correr otra vez.
-- =====================================================================

-- 1. Extensiones (en Supabase vienen disponibles; aquí solo se activan si faltan).
do $$
begin
  if to_regnamespace('cron') is null then
    create extension if not exists pg_cron with schema pg_catalog;
    grant usage on schema cron to postgres;
    grant all privileges on all tables in schema cron to postgres;
  end if;
  if to_regnamespace('net') is null then
    create extension if not exists pg_net with schema extensions;
  end if;
end $$;

-- 2. Esquema privado: no lo ve la API (PostgREST solo expone «public») y los roles de la API no tienen permiso.
create schema if not exists remhub_cron;

-- Registro de cada llamada (para revisar la respuesta de RemHub). Se guardan 30 días.
create table if not exists remhub_cron.calls (
  id bigserial primary key,
  path text not null,
  request_id bigint,
  at timestamptz not null default now()
);
create index if not exists remhub_cron_calls_path_at on remhub_cron.calls (path, at desc);

-- Rutas que pueden llamarse desde aquí: las tareas programadas de RemHub (todas exigen la llave).
-- Están también las diarias, la mensual y la cola fiscal: pasarlas a Supabase es una línea con cron.schedule.
create or replace function remhub_cron.paths()
returns text[] language sql immutable set search_path = public as $$
  select array[
    '/api/notify/offline-watch', '/api/push/publish-reminders', '/api/demo/reset',
    '/api/audit/anchor', '/api/push/payables', '/api/push/daily-close', '/api/saas/fiscal-close',
    '/api/fiscal/jobs'
  ]::text[]
$$;

-- 3. La llamada: lee la llave de Vault en el momento y pide la ruta a RemHub con «Authorization: Bearer».
--    https://remhub.co directo: pg_net no sigue redirecciones (ver 20261270).
create or replace function remhub_cron.call(p_path text)
returns bigint
language plpgsql volatile
set search_path = public
as $$
declare
  v_secret text;
  v_id bigint;
begin
  if p_path is null or not (p_path = any (remhub_cron.paths())) then
    raise exception 'Ruta no permitida para tareas programadas: %', coalesce(p_path, '(vacía)');
  end if;
  if to_regclass('vault.decrypted_secrets') is null then
    raise exception 'Supabase Vault no está disponible: no hay dónde leer la llave «remhub_cron_secret».';
  end if;
  select s.decrypted_secret into v_secret from vault.decrypted_secrets s where s.name = 'remhub_cron_secret' limit 1;
  if coalesce(length(v_secret), 0) < 16 then
    raise exception 'Falta la llave «remhub_cron_secret» en Supabase Vault (debe ser la misma CRON_SECRET de Vercel).';
  end if;
  v_id := net.http_get(
    url := 'https://remhub.co' || p_path,
    headers := jsonb_build_object('Authorization', 'Bearer ' || v_secret),
    timeout_milliseconds := 120000
  );
  insert into remhub_cron.calls (path, request_id) values (p_path, v_id);
  delete from remhub_cron.calls where at < now() - interval '30 days';
  return v_id;
end;
$$;

-- 4. Cómo van: cada tarea, su última ejecución y lo que respondió RemHub
--    (las respuestas de pg_net se guardan unas 6 horas; la ejecución queda en cron.job_run_details).
create or replace view remhub_cron.estado as
select
  j.jobname as tarea,
  j.schedule as cuando_utc,
  j.active as activa,
  d.start_time as ultima_ejecucion,
  d.status as resultado,
  d.return_message as mensaje,
  c.at as ultima_llamada,
  r.status_code as respuesta_http,
  r.timed_out as se_demoro,
  r.error_msg as error_red,
  left(r.content, 300) as respuesta
from cron.job j
left join lateral (
  select x.start_time, x.status, x.return_message from cron.job_run_details x
  where x.jobid = j.jobid order by x.start_time desc nulls last limit 1
) d on true
left join lateral (
  select y.at, y.request_id from remhub_cron.calls y
  where position(y.path in j.command) > 0 order by y.at desc limit 1
) c on true
left join net._http_response r on r.id = c.request_id
where j.jobname like 'remhub-%';

-- 5. Nadie de la API entra aquí (solo el dueño de la base y las tareas de pg_cron, que corren como postgres).
do $$
declare v_role text;
begin
  revoke all on schema remhub_cron from public;
  revoke all on all tables in schema remhub_cron from public;
  revoke all on all sequences in schema remhub_cron from public;
  revoke all on all functions in schema remhub_cron from public;
  foreach v_role in array array['anon', 'authenticated', 'service_role'] loop
    if exists (select 1 from pg_roles where rolname = v_role) then
      execute format('revoke all on schema remhub_cron from %I', v_role);
      execute format('revoke all on all tables in schema remhub_cron from %I', v_role);
      execute format('revoke all on all sequences in schema remhub_cron from %I', v_role);
      execute format('revoke all on all functions in schema remhub_cron from %I', v_role);
    end if;
  end loop;
end $$;

-- 6. Las tareas (horas en UTC, como en Vercel). Con el mismo nombre, pg_cron la actualiza: no se duplican.
select cron.schedule('remhub-offline-watch', '0 * * * *', $$select remhub_cron.call('/api/notify/offline-watch')$$);
select cron.schedule('remhub-publish-reminders', '0 * * * *', $$select remhub_cron.call('/api/push/publish-reminders')$$);
select cron.schedule('remhub-demo-reset', '*/10 * * * *', $$select remhub_cron.call('/api/demo/reset')$$);

-- 7. Avisos al correr la migración.
do $$
declare v_other text;
begin
  if to_regclass('vault.decrypted_secrets') is null then
    raise notice 'Supabase Vault no está disponible: las tareas fallarán hasta tener la llave «remhub_cron_secret».';
  elsif not exists (select 1 from vault.decrypted_secrets where name = 'remhub_cron_secret') then
    raise notice 'Falta la llave. Corre: select vault.create_secret(''<CRON_SECRET de Vercel>'', ''remhub_cron_secret'', ''Tareas programadas de RemHub'');';
  end if;
  select string_agg(format('%s (%s)', jobname, schedule), ', ') into v_other
  from cron.job
  where jobname not like 'remhub-%'
    and (command like '%/api/notify/offline-watch%' or command like '%/api/push/publish-reminders%' or command like '%/api/demo/reset%');
  if v_other is not null then
    raise notice 'Ojo: estas tareas ya llaman a las mismas rutas y correrían dos veces: %. Bórralas con cron.unschedule(''nombre'').', v_other;
  end if;
end $$;
