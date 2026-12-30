/**
 * Tareas programadas de RemHub (docs/TAREAS_PROGRAMADAS.md). Vercel Hobby rechaza el despliegue si una tarea de
 * vercel.json corre más de una vez al día; las de cada hora o cada pocos minutos van en Supabase (pg_cron, 20261367).
 * Esto falla si una tarea se pierde, queda en los dos lados (correría dos veces) o cambia de frecuencia.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

const ROOT = new URL("../../", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const API = join(ROOT, "src", "app", "api");
const MIGRATIONS = join(ROOT, "tests", "sql", "migraciones");

/** Cada tarea y cada cuánto corre (UTC). Cambiar una frecuencia es una decisión: se cambia aquí a propósito. */
const EXPECTED: Record<string, string> = {
  "/api/audit/anchor": "0 8 * * *", // ancla diaria de la auditoría (3:00 a. m. Colombia)
  "/api/push/payables": "0 13 * * *", // cuentas por pagar, deudas, plan y cumpleaños (8:00 a. m.)
  "/api/push/daily-close": "0 2 * * *", // cierre del día (9:00 p. m.)
  "/api/saas/fiscal-close": "0 8 1 * *", // cierre del mes de facturación electrónica (día 1)
  "/api/notify/offline-watch": "0 * * * *", // plazo de las facturas de contingencia (cada hora)
  "/api/push/publish-reminders": "0 * * * *", // aviso de «¡Publícame!» a la hora de cada tienda (cada hora)
  "/api/demo/reset": "*/10 * * * *", // reinicio de la tienda demo (cada 10 minutos)
};

function vercelCrons(): Array<{ path: string; schedule: string }> {
  const json = JSON.parse(readFileSync(join(ROOT, "vercel.json"), "utf8")) as { crons?: Array<{ path: string; schedule: string }> };
  return json.crons ?? [];
}

/** Las tareas «remhub-…» de pg_cron según las migraciones (la última definición de cada una gana). */
function pgCronJobs(): Map<string, { schedule: string; path: string }> {
  const jobs = new Map<string, { schedule: string; path: string }>();
  for (const file of readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql")).sort()) {
    const sql = readFileSync(join(MIGRATIONS, file), "utf8");
    const re = /cron\.(schedule|unschedule)\(\s*'(remhub-[a-z0-9-]+)'(?:\s*,\s*'([^']+)'\s*,\s*\$\$\s*select remhub_cron\.call\('([^']+)'\)\s*\$\$)?\s*\)/g;
    for (const m of sql.matchAll(re)) {
      if (m[1] === "unschedule") jobs.delete(m[2]);
      else if (m[3] && m[4]) jobs.set(m[2], { schedule: m[3], path: m[4] });
    }
  }
  return jobs;
}

function allowedPaths(): string[] {
  const sql = readFileSync(join(MIGRATIONS, "20261367_tareas_programadas_supabase.sql"), "utf8");
  const body = sql.match(/function remhub_cron\.paths\(\)[\s\S]*?array\[([\s\S]*?)\]::text\[\]/)?.[1] ?? "";
  return [...body.matchAll(/'([^']+)'/g)].map((m) => m[1]);
}

/** Rutas que solo se llaman con la llave de las tareas programadas (cronAuthorized). */
function cronRoutes(): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const f of readdirSync(dir)) {
      const p = join(dir, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (f === "route.ts" && /\bcronAuthorized\(/.test(readFileSync(p, "utf8"))) {
        out.push("/api/" + relative(API, p).split(sep).slice(0, -1).join("/"));
      }
    }
  };
  walk(API);
  return out.sort();
}

/** Vercel Hobby: minuto y hora fijos (una vez al día como mucho). */
const oncePerDay = (schedule: string) => {
  const [minute, hour] = schedule.trim().split(/\s+/);
  return /^\d+$/.test(minute ?? "") && /^\d+$/.test(hour ?? "");
};

test("vercel.json solo tiene tareas de una vez al día (Hobby rechaza el despliegue si no)", () => {
  for (const c of vercelCrons()) assert.ok(oncePerDay(c.schedule), `${c.path} «${c.schedule}» corre más de una vez al día: pásala a Supabase (pg_cron)`);
});

test("Cada tarea programada está en un solo lado y con su frecuencia", () => {
  const where = new Map<string, string[]>();
  const add = (path: string, place: string) => where.set(path, [...(where.get(path) ?? []), place]);
  for (const c of vercelCrons()) add(c.path, `vercel ${c.schedule}`);
  for (const [name, j] of pgCronJobs()) add(j.path, `pg_cron ${j.schedule} (${name})`);

  for (const [path, schedule] of Object.entries(EXPECTED)) {
    const places = where.get(path) ?? [];
    assert.equal(places.length, 1, `${path}: debe estar programada exactamente una vez, está en ${JSON.stringify(places)}`);
    assert.equal(places[0].split(" ").slice(1, 6).join(" "), schedule, `${path}: cambió su frecuencia (${places[0]})`);
  }
  for (const path of where.keys()) assert.ok(path in EXPECTED, `${path} está programada pero no aparece en esta prueba ni en docs/TAREAS_PROGRAMADAS.md`);
});

test("Toda ruta con la llave de tareas programadas tiene su tarea", () => {
  assert.deepEqual(cronRoutes(), Object.keys(EXPECTED).sort());
});

test("Las tareas de Supabase llaman solo a rutas permitidas que existen", () => {
  const allowed = allowedPaths();
  assert.ok(allowed.length >= 3);
  for (const [name, j] of pgCronJobs()) {
    assert.ok(allowed.includes(j.path), `${name}: ${j.path} no está en remhub_cron.paths()`);
  }
  for (const path of allowed) assert.ok(existsSync(join(API, ...path.replace(/^\/api\//, "").split("/"), "route.ts")), `${path} no existe`);
});
