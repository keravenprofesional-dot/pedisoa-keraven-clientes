-- ============================================================
-- EL COSTO DE LOS PRODUCTOS LO VE SOLO EL DUEÑO (decidido por él, 5-dic-2026)
--
-- Antes lo veía y cambiaba también quien tenía el permiso de Productos
-- o de la Cartera. Ahora solo el supremo (es_supremo()).
-- ============================================================
drop policy if exists costo_ver on producto_costos;
create policy costo_ver on producto_costos for select to authenticated using (es_supremo());
drop policy if exists costo_poner on producto_costos;
create policy costo_poner on producto_costos for insert to authenticated with check (es_supremo());
drop policy if exists costo_cambiar on producto_costos;
create policy costo_cambiar on producto_costos for update to authenticated using (es_supremo()) with check (es_supremo());
drop policy if exists costo_historial_ver on producto_costos_historial;
create policy costo_historial_ver on producto_costos_historial for select to authenticated using (es_supremo());
