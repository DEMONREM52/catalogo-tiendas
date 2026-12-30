# Tareas programadas de RemHub

Vercel está en el plan Hobby (desde diciembre de 2026). Ese plan rechaza **todo el despliegue** si `vercel.json` tiene una tarea
que corre más de una vez al día. Por eso:

- **Las tareas diarias y la mensual** siguen en `vercel.json`. Hobby las permite, pero las lanza en cualquier momento dentro de
  la hora indicada (por ejemplo, la de las 8:00 puede llegar entre 8:00 y 8:59).
- **Las de cada hora y la de cada 10 minutos** pasaron a Supabase (pg_cron + pg_net, migración 20261367). Llaman a la misma
  ruta de RemHub que llamaba Vercel, con la misma llave, así que el código de cada tarea no cambió.

`tests/infra/tareas-programadas.test.ts` falla si una tarea de `vercel.json` corre más de una vez al día, si una tarea se pierde,
si queda en los dos lados (correría dos veces) o si cambia su frecuencia.

## Las tareas

Horas en UTC, como las leen Vercel y pg_cron; entre paréntesis, la hora de Colombia (UTC−5).

| Ruta | Qué hace | Dónde | Cuándo |
|---|---|---|---|
| `/api/audit/anchor` | Verifica la cadena de auditoría de la plataforma y de cada tienda. Envía el ancla firmada fuera de Supabase, por correo o webhook. | Vercel | `0 8 * * *` (3:00 a. m.) |
| `/api/push/payables` | Avisos al celular y por WhatsApp: cuentas por pagar vencidas o por vencer, deudas vencidas de los puntos con la bodega, plan de RemHub por vencer y cumpleaños del equipo. También quita los permisos temporales vencidos. | Vercel | `0 13 * * *` (8:00 a. m.) |
| `/api/push/daily-close` | Cierre del día al celular y por WhatsApp: ventas por punto, quién vendió más, cajas, traslados y pedidos pendientes, agotados y ventas bajo costo. | Vercel | `0 2 * * *` (9:00 p. m.) |
| `/api/saas/fiscal-close` | Cierre del mes de facturación electrónica: cuenta los documentos aceptados por la DIAN y crea los cobros de documentos extra. | Vercel | `0 8 1 * *` (día 1, 3:00 a. m.) |
| `/api/notify/offline-watch` | Plazo de 48 h de las facturas de contingencia: avisa a las 24 h, a las 6 h y al vencer, por WhatsApp y al celular. | Supabase `remhub-offline-watch` | `0 * * * *` (cada hora) |
| `/api/push/publish-reminders` | Aviso de «¡Publícame!» y tareas de productos, a la hora que escogió cada tienda. | Supabase `remhub-publish-reminders` | `0 * * * *` (cada hora) |
| `/api/demo/reset` | Reinicia la tienda demo cuando ya pasó el tiempo que escogió el admin. Si está apagada, no hace nada. | Supabase `remhub-demo-reset` | `*/10 * * * *` (cada 10 min) |

Todas exigen `Authorization: Bearer <CRON_SECRET>` (`cronAuthorized`, comparación en tiempo constante). Ninguna duplica
si corre dos veces:

- Los avisos se marcan por persona y día en `erp_push_log` y `erp_whatsapp_log`.
- El cierre fiscal es idempotente.
- La demo revisa si ya le toca.

Si en el cambio de Vercel a Supabase una tarea corre en los dos lados, no se repite ningún aviso.

**Sin programar:** `/api/fiscal/jobs` es la cola de reintentos de la facturación electrónica. El POS envía en el momento y el centro
fiscal tiene «Procesar pendientes». La documentación sugiere programarla cada 5 a 10 minutos, pero nunca estuvo en
`vercel.json`. Ya está permitida en Supabase; para activarla, corre `select cron.schedule('remhub-fiscal-jobs', '*/10 * * * *', $$select remhub_cron.call('/api/fiscal/jobs')$$);`
y agrégala a `EXPECTED` en la prueba.

## Cómo funciona en Supabase

- `remhub_cron.call(ruta)` lee la llave de **Supabase Vault** (`remhub_cron_secret`) en el momento. Luego pide
  `https://remhub.co` + ruta con `net.http_get`, con un tiempo de espera de 2 minutos, y anota la llamada en
  `remhub_cron.calls`, que guarda 30 días.
- **Solo se pueden llamar las rutas de `remhub_cron.paths()`.**
- Las llamadas van a `remhub.co` directo porque pg_net no sigue redirecciones (ver 20261270).
- El esquema `remhub_cron` no lo ve la API: PostgREST solo expone `public`. Además, `anon`, `authenticated` y
  `service_role` no tienen permiso en él. Las tareas de pg_cron corren como `postgres`.
- **La llave nunca queda escrita en la tarea ni en el repositorio.** Mientras una llamada espera en la cola de pg_net, que son
  segundos, la llave queda en `net.http_request_queue`. Ahí solo la ve quien se conecta directo a la base, no los usuarios
  de la app ([Supabase](https://supabase.com/kb/troubleshooting/database-roles-can-read-request-headers-queued-by-pg_net-ad6357)).

## Ponerlo en marcha (una vez)

1. **La llave en Vercel.** Ve a Settings → Environment Variables → `CRON_SECRET`.
   - Si no existe o no puedes ver su valor, crea una nueva: un texto aleatorio de 32 caracteres o más.
   - Después redespliega, para que Vercel la tome.
2. **La misma llave en Supabase.** En el editor SQL corre esto (no lo guardes en ningún archivo):
   ```sql
   select vault.create_secret('<CRON_SECRET>', 'remhub_cron_secret', 'Tareas programadas de RemHub');
   ```
   Para cambiarla después:
   ```sql
   select vault.update_secret((select id from vault.secrets where name = 'remhub_cron_secret'), '<NUEVA>');
   ```
3. **La migración.** Corre `20261367_tareas_programadas_supabase.sql`. Si falta la llave, o si otra tarea ya llama a las mismas
   rutas, lo avisa.
4. **Probar sin esperar.** Esto no manda nada si la demo está apagada:
   ```sql
   select remhub_cron.call('/api/demo/reset');
   ```
   Unos segundos después corre esto:
   ```sql
   select tarea, respuesta_http, respuesta, error_red from remhub_cron.estado;
   ```
   - `200` con `{"ok":...}`: todo está bien.
   - `401`: la llave de Vault no es igual a `CRON_SECRET` de Vercel.

## Revisar

```sql
select * from remhub_cron.estado;                                    -- cada tarea: última ejecución y lo que respondió RemHub
select jobname, schedule, active from cron.job order by jobname;     -- todas las tareas de pg_cron
select * from cron.job_run_details order by start_time desc limit 20;
```

`respuesta_http` queda en blanco pasadas unas 6 horas, porque pg_net borra sus respuestas. La ejecución sigue en `cron.job_run_details`.

Para pausar una tarea:

```sql
select cron.alter_job((select jobid from cron.job where jobname = 'remhub-demo-reset'), active := false);
```

## Pasar una diaria a Supabase (hora exacta)

Hazlo en el mismo cambio: una migración nueva con `cron.schedule('remhub-…', '<misma hora>', $$select remhub_cron.call('<ruta>')$$)`
y quitar la tarea de `vercel.json`. La prueba exige que cada tarea esté en un solo lado.

Otra opción es **Vercel Schedules**, el reemplazo de Cron Jobs en Vercel, que está en beta. En Hobby permite cada 15 minutos,
con hasta 15 minutos de retraso ([Vercel](https://vercel.com/docs/schedules)).
