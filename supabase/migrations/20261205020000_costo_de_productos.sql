-- ============================================================
-- COSTO DE CADA PRODUCTO (lo que le cuesta a Keraven)
--
-- Sirve para calcular la ganancia de cada venta (precio − costo).
-- Va en su propia tabla y NO en products, porque las clientas leen
-- products para ver el catálogo: el costo nunca debe llegarles.
-- Lo ven y lo cambian solo quienes manejan Productos o la Cartera.
-- ============================================================
create table if not exists producto_costos (
  product_id       uuid primary key references products(id) on delete cascade,
  costo            numeric(12,2) not null check (costo >= 0),
  actualizado_por  uuid default auth.uid(),
  actualizado_por_texto text,
  actualizado_en   timestamptz not null default now()
);

-- Historial: cada cambio de costo queda anotado (antes, después, quién, cuándo).
create table if not exists producto_costos_historial (
  id          bigserial primary key,
  product_id  uuid not null,
  antes       numeric(12,2),
  despues     numeric(12,2),
  quien       uuid,
  quien_texto text,
  cuando      timestamptz not null default now()
);

create or replace function producto_costo_quien()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.actualizado_por := auth.uid();
  new.actualizado_por_texto := (select full_name from profiles where id = auth.uid());
  new.actualizado_en := now();
  if tg_op = 'INSERT' or new.costo is distinct from old.costo then
    insert into producto_costos_historial (product_id, antes, despues, quien, quien_texto)
    values (new.product_id, case when tg_op = 'UPDATE' then old.costo end, new.costo, auth.uid(), new.actualizado_por_texto);
  end if;
  return new;
end $$;
drop trigger if exists trg_costo_quien on producto_costos;
create trigger trg_costo_quien before insert or update on producto_costos
for each row execute function producto_costo_quien();

alter table producto_costos enable row level security;
alter table producto_costos_historial enable row level security;
revoke all on producto_costos, producto_costos_historial from anon;
revoke insert, update, delete, truncate on producto_costos_historial from authenticated;
revoke delete, truncate on producto_costos from authenticated;

drop policy if exists costo_ver on producto_costos;
create policy costo_ver on producto_costos for select to authenticated
  using (tiene_permiso('productos') or tiene_permiso('cartera_ver') or tiene_permiso('cartera_admin'));
drop policy if exists costo_poner on producto_costos;
create policy costo_poner on producto_costos for insert to authenticated with check (tiene_permiso('productos'));
drop policy if exists costo_cambiar on producto_costos;
create policy costo_cambiar on producto_costos for update to authenticated
  using (tiene_permiso('productos')) with check (tiene_permiso('productos'));
drop policy if exists costo_historial_ver on producto_costos_historial;
create policy costo_historial_ver on producto_costos_historial for select to authenticated
  using (tiene_permiso('productos') or tiene_permiso('cartera_admin'));
