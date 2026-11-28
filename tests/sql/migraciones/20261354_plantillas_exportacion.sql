-- =====================================================================
-- REMHUB · Plantillas de exportación (Data Studio)
--
--   erp_export_templates: cómo sale un Excel de «Importar y exportar»
--   (columnas, orden, nombres, tema, portada, fotos y filtros).
--   · Cada persona guarda las suyas; si la comparte, la ve toda la tienda.
--   · Solo la ve quien tiene «Exportar a Excel/CSV» en esa tienda.
--   · Solo la cambia o la borra quien la hizo (o el dueño de la tienda).
--   · No guarda datos: solo el diseño (máximo 20 kB).
-- No borra datos. No cambia permisos. Es idempotente.
-- =====================================================================

create table if not exists public.erp_export_templates (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  user_id uuid not null default auth.uid(),
  export_key text not null check (export_key ~ '^[a-z_]{2,40}$'),
  name text not null check (length(btrim(name)) between 1 and 60),
  config jsonb not null default '{}'::jsonb check (jsonb_typeof(config) = 'object' and pg_column_size(config) <= 20000),
  shared boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists erp_export_templates_name on public.erp_export_templates (store_id, user_id, export_key, lower(name));

alter table public.erp_export_templates enable row level security;
revoke all on public.erp_export_templates from public, anon, authenticated;
grant select, insert, update, delete on public.erp_export_templates to authenticated;

drop policy if exists erp_export_templates_read on public.erp_export_templates;
create policy erp_export_templates_read on public.erp_export_templates for select to authenticated
  using (public.erp_can(store_id, 'exports') and (user_id = auth.uid() or shared));

drop policy if exists erp_export_templates_insert on public.erp_export_templates;
create policy erp_export_templates_insert on public.erp_export_templates for insert to authenticated
  with check (public.erp_can(store_id, 'exports') and user_id = auth.uid());

drop policy if exists erp_export_templates_update on public.erp_export_templates;
create policy erp_export_templates_update on public.erp_export_templates for update to authenticated
  using (public.erp_can(store_id, 'exports')
         and (user_id = auth.uid() or exists (select 1 from public.stores s where s.id = store_id and s.owner_id = auth.uid())))
  with check (public.erp_can(store_id, 'exports'));

drop policy if exists erp_export_templates_delete on public.erp_export_templates;
create policy erp_export_templates_delete on public.erp_export_templates for delete to authenticated
  using (public.erp_can(store_id, 'exports')
         and (user_id = auth.uid() or exists (select 1 from public.stores s where s.id = store_id and s.owner_id = auth.uid())));

-- No se puede pasar una plantilla a otra tienda ni a otra persona al editarla.
create or replace function public.erp__export_template_guard()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.store_id is distinct from old.store_id or new.user_id is distinct from old.user_id then
    raise exception 'Una plantilla no cambia de tienda ni de dueño.' using errcode = '42501';
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists erp_export_templates_guard on public.erp_export_templates;
create trigger erp_export_templates_guard before update on public.erp_export_templates
  for each row execute function public.erp__export_template_guard();

notify pgrst, 'reload schema';
