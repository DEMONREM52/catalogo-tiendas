// Pruebas de 20261367: las tareas de cada hora y cada 10 minutos pasan de Vercel a Supabase (pg_cron + pg_net).
// PGlite no trae pg_cron, pg_net ni Vault: aquí se imitan con lo mínimo que la migración usa.
import { PGlite } from "@electric-sql/pglite";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const MIG = process.env.REMHUB_MIGRATIONS ?? path.join(here, "migraciones");
const M = fs.readFileSync(path.join(MIG, "20261367_tareas_programadas_supabase.sql"), "utf8");

const db = new PGlite();
await db.exec(`
create role anon nologin; create role authenticated nologin; create role service_role nologin;
create schema cron;
create table cron.job (jobid bigserial primary key, jobname text unique, schedule text not null, command text not null, active boolean not null default true);
create table cron.job_run_details (runid bigserial primary key, jobid bigint, status text, return_message text, start_time timestamptz default now());
create function cron.schedule(job_name text, schedule text, command text) returns bigint language sql as $$
  insert into cron.job (jobname, schedule, command) values (job_name, schedule, command)
  on conflict (jobname) do update set schedule = excluded.schedule, command = excluded.command returning jobid $$;
create schema net;
create table net._http_response (id bigint primary key, status_code int, content text, timed_out boolean, error_msg text);
create table net.sent (id bigserial primary key, url text, headers jsonb, timeout_ms int);
create function net.http_get(url text, params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds int default 5000)
  returns bigint language sql as $$ insert into net.sent (url, headers, timeout_ms) values (url, headers, timeout_milliseconds) returning id $$;
create schema vault;
create table vault.decrypted_secrets (name text unique, decrypted_secret text);
-- Una tarea vieja, hecha a mano, que llama a la misma ruta: la migración debe avisarla y no tocarla.
insert into cron.job (jobname, schedule, command) values ('vieja-demo', '*/5 * * * *', 'select net.http_get(''https://remhub.co/api/demo/reset'')');
`);

let fail = 0;
let n = 0;
const ok = (c, l, x) => { n++; console.log(`  ${c ? "✔" : "✘"} ${l}${c ? "" : " → " + JSON.stringify(x)}`); if (!c) fail++; };
const throws = async (sql, re, l) => {
  try { await db.exec(sql); ok(false, l, "no falló"); }
  catch (e) { ok(re.test(String(e.message)), l, e.message); }
};

const notices = [];
await db.query("select 1"); // conexión lista
const run = async (sql) => { const r = await db.exec(sql, { onNotice: (m) => notices.push(m.message) }); return r; };

await run(M);
await run(M); // idempotente
const jobs = Object.fromEntries((await db.query("select jobname, schedule, command from cron.job where jobname like 'remhub-%' order by jobname")).rows.map((r) => [r.jobname, r]));
ok(Object.keys(jobs).length === 3, "Tres tareas, sin duplicarse al correr dos veces", Object.keys(jobs));
ok(jobs["remhub-offline-watch"]?.schedule === "0 * * * *", "Vigilancia sin conexión: cada hora", jobs["remhub-offline-watch"]);
ok(jobs["remhub-publish-reminders"]?.schedule === "0 * * * *", "Publícame: cada hora", jobs["remhub-publish-reminders"]);
ok(jobs["remhub-demo-reset"]?.schedule === "*/10 * * * *", "Tienda demo: cada 10 minutos", jobs["remhub-demo-reset"]);
ok((await db.query("select count(*)::int n from cron.job where jobname = 'vieja-demo'")).rows[0].n === 1, "La tarea vieja no se borra sola");
ok(notices.some((m) => /vieja-demo/.test(m)), "…pero se avisa que correría dos veces", notices);
ok(notices.some((m) => /Falta la llave/.test(m)), "Sin la llave en Vault, la migración lo avisa", notices);

// Sin llave: la tarea falla con un mensaje claro y no llama a nadie.
await throws("select remhub_cron.call('/api/demo/reset')", /Falta la llave/, "Sin llave no llama a RemHub");
ok((await db.query("select count(*)::int n from net.sent")).rows[0].n === 0, "…y no salió ninguna llamada");
await db.exec("insert into vault.decrypted_secrets values ('remhub_cron_secret', 'corta')");
await throws("select remhub_cron.call('/api/demo/reset')", /Falta la llave/, "Una llave corta tampoco sirve");
await db.exec("update vault.decrypted_secrets set decrypted_secret = 'llave-de-prueba-0123456789-abcdef' where name = 'remhub_cron_secret'");

// Con llave: cada tarea llama a su ruta en remhub.co con la llave en «Authorization».
for (const j of Object.values(jobs)) await db.exec(j.command);
const sent = (await db.query("select url, headers, timeout_ms from net.sent order by id")).rows;
ok(sent.length === 3, "Las tres tareas llaman", sent);
ok(sent.map((s) => s.url).sort().join(" ") === "https://remhub.co/api/demo/reset https://remhub.co/api/notify/offline-watch https://remhub.co/api/push/publish-reminders",
  "A las mismas rutas que llamaba Vercel, en remhub.co", sent.map((s) => s.url));
ok(sent.every((s) => s.headers.Authorization === "Bearer llave-de-prueba-0123456789-abcdef"), "Con «Authorization: Bearer» y la llave de Vault", sent.map((s) => s.headers));
ok(sent.every((s) => s.timeout_ms === 120000), "Espera hasta 2 minutos la respuesta", sent.map((s) => s.timeout_ms));
ok(!Object.values(jobs).some((j) => /llave-de-prueba/.test(j.command)), "La llave nunca queda escrita en la tarea");

// Solo rutas permitidas.
await throws("select remhub_cron.call('/api/payments/mark-paid')", /no permitida/, "Otra ruta no se puede llamar");
await throws("select remhub_cron.call('/api/demo/reset?x=1')", /no permitida/, "Ni la misma con algo agregado");
await throws("select remhub_cron.call('https://otro.com/api/demo/reset')", /no permitida/, "Ni otro dominio");
await throws("select remhub_cron.call(null)", /no permitida/, "Ni vacía");

// Cómo van: la última llamada y lo que respondió RemHub.
const demoId = (await db.query("select request_id from remhub_cron.calls where path = '/api/demo/reset' order by id desc limit 1")).rows[0].request_id;
await db.exec(`insert into net._http_response values (${Number(demoId)}, 200, '{"ok":true,"skipped":"off"}', false, null)`);
await db.exec("insert into cron.job_run_details (jobid, status, return_message) select jobid, 'succeeded', '1 row' from cron.job where jobname = 'remhub-demo-reset'");
const estado = Object.fromEntries((await db.query("select * from remhub_cron.estado")).rows.map((r) => [r.tarea, r]));
ok(Object.keys(estado).length === 3, "«estado» muestra las tres tareas de RemHub (no las demás)", Object.keys(estado));
ok(estado["remhub-demo-reset"]?.respuesta_http === 200 && /skipped/.test(estado["remhub-demo-reset"]?.respuesta ?? ""), "…con la respuesta de RemHub", estado["remhub-demo-reset"]);
ok(estado["remhub-demo-reset"]?.resultado === "succeeded", "…y el resultado de la ejecución", estado["remhub-demo-reset"]);
ok(estado["remhub-offline-watch"]?.ultima_llamada && estado["remhub-offline-watch"]?.respuesta_http === null, "Sin respuesta todavía, queda en blanco", estado["remhub-offline-watch"]);

// Nadie de la API entra.
for (const role of ["anon", "authenticated", "service_role"]) {
  await throws(`set role ${role}; select remhub_cron.call('/api/demo/reset')`, /permission denied/, `${role} no puede llamar las tareas`);
  await db.exec("reset role");
  await throws(`set role ${role}; select * from remhub_cron.estado`, /permission denied/, `${role} no puede ver el estado`);
  await db.exec("reset role");
}

console.log(`\n${fail ? "FALLÓ" : `${n} pruebas OK, 0 fallidas`}`);
process.exit(fail ? 1 : 0);
