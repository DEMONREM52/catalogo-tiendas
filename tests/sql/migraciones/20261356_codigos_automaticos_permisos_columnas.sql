-- =====================================================================
-- 20261356 · Corrige 20261355: las columnas nuevas de «products» no se podían leer
--
-- «products» tiene permisos POR COLUMNA para «authenticated» (20261107 esconde cost_price; 20261114,
-- 20261123 y 20261206 ajustan otras). Las columnas que 20261355 agregó (code_prefix, legacy_codes)
-- quedaron sin permiso, y cualquier consulta que las pida falla con
-- «permission denied for table products». Por eso el POS no cargaba.
--
-- Hace lo mismo que 20261114 para el resto de columnas:
--   · leer code_prefix y legacy_codes (no son datos sensibles: son códigos del producto);
--   · editar code_prefix (prefijo propio desde la ficha), solo si la edición de products es por columna.
-- legacy_codes NO se puede editar desde la app: lo llena el sistema (disparador y activación).
-- No toca cost_price, last_cost ni márgenes. No toca anon. Idempotente.
-- Requiere 20261355.
-- =====================================================================

grant select (code_prefix, legacy_codes) on public.products to authenticated;

do $$
begin
  if not has_table_privilege('authenticated', 'public.products', 'UPDATE') then
    execute 'grant update (code_prefix) on public.products to authenticated';
  end if;
end $$;

notify pgrst, 'reload schema';
