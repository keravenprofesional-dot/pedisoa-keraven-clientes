-- ============================================================
-- IMPUESTOS EN CUENTAS APARTE + ITBIS DE LAS COMPRAS
--
-- Decidido por el dueño (5-dic-2026):
--   · Los impuestos se separan en cuentas aparte: «ITBIS por pagar»,
--     «Anticipo» y «Residuos sólidos». Al repartir con la regla, se apartan
--     PRIMERO: ITBIS = 18/118 de lo que se reparte; anticipo y residuos = lo que
--     falte del monto fijo del mes. Lo demás se reparte con la regla de siempre.
--   · El ITBIS que se pagó en las compras se le resta al ITBIS de las ventas,
--     AUNQUE la compra no tenga comprobante fiscal (los NCF los lleva en otra
--     plataforma). Se anota en cada gasto («ITBIS de esta compra»).
-- ============================================================

alter table cartera_cuentas add column if not exists impuesto text check (impuesto in ('itbis', 'anticipo', 'residuos'));
create unique index if not exists cartera_cuentas_impuesto on cartera_cuentas (impuesto) where impuesto is not null;
alter table cartera_operaciones add column if not exists itbis numeric(12,2) not null default 0 check (itbis >= 0);
comment on column cartera_operaciones.itbis is 'Gasto: ITBIS que se pagó en esa compra (se resta del ITBIS de las ventas).';

insert into cartera_cuentas (nombre, descripcion, orden, impuesto)
select x.n, x.d, x.o, x.i from (values
  ('ITBIS por pagar',  'El ITBIS que se aparta de cada reparto para pagarlo a la DGII.',          1, 'itbis'),
  ('Anticipo',         'El anticipo del Impuesto sobre la Renta que se paga cada mes a la DGII.', 2, 'anticipo'),
  ('Residuos sólidos', 'Lo que se paga cada mes al ayuntamiento por la basura.',                  3, 'residuos')
) as x(n, d, o, i)
where not exists (select 1 from cartera_cuentas where impuesto = x.i)
  and not exists (select 1 from cartera_cuentas where lower(trim(nombre)) = lower(x.n));

create or replace function cartera_operacion_fija()
returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    if old.estado <> 'borrador' then
      raise exception 'Una operación % no se borra: se corrige con un reverso', old.estado;
    end if;
    return old;
  end if;
  -- Solo se permiten estos pasos de estado.
  if not (
       (old.estado = new.estado and old.estado = 'borrador')
    or (old.estado = 'borrador'   and new.estado = 'confirmada')
    or (old.estado = 'pendiente'  and new.estado in ('confirmada', 'rechazada'))
    or (old.estado = 'confirmada' and new.estado = 'revertida')
  ) then
    raise exception 'Una operación % no se puede cambiar', old.estado;
  end if;
  -- Fuera del borrador no cambian los datos de la operación.
  if old.estado <> 'borrador' and (
       new.numero, new.tipo, new.fecha, new.monto, new.descripcion, new.referencia, new.comprobante,
       new.responsable, new.order_id, new.creado_por, new.creado_en, new.clave, new.revierte, new.base, new.itbis)
       is distinct from
      (old.numero, old.tipo, old.fecha, old.monto, old.descripcion, old.referencia, old.comprobante,
       old.responsable, old.order_id, old.creado_por, old.creado_en, old.clave, old.revierte, old.base, old.itbis) then
    raise exception 'Los datos de una operación ya hecha no se cambian';
  end if;
  return new;
end $$;

drop function if exists cartera_gasto(uuid, numeric, date, text, text, text, text, text);
create or replace function cartera_gasto(p_cuenta uuid, p_monto numeric, p_fecha date, p_descripcion text,
                                         p_responsable text default null, p_referencia text default null,
                                         p_comprobante text default null, p_clave text default null,
                                         p_itbis numeric default 0)
returns cartera_operaciones language plpgsql security definer set search_path = public as $$
declare
  op    cartera_operaciones;
  c     cartera_cuentas;
  f     date;
  lim   numeric;
  esperar boolean;
begin
  perform cartera_exigir('cartera_operar');
  op := cartera_ya_hecha(p_clave);
  if op.id is not null then return op; end if;
  perform cartera_turno();
  c := cartera_cuenta_viva(p_cuenta);
  f := cartera_fecha_valida(p_fecha);
  if p_monto is null or p_monto <= 0 then raise exception 'Escribe el monto del gasto'; end if;
  if round(p_monto, 2) <> p_monto then raise exception 'El monto lleva como mucho 2 decimales'; end if;
  if cartera_texto(p_descripcion, 300) is null then raise exception 'Escribe en qué se gastó'; end if;
  p_itbis := coalesce(p_itbis, 0);
  if p_itbis < 0 or round(p_itbis, 2) <> p_itbis then raise exception 'El ITBIS de la compra no es válido'; end if;
  if p_itbis > p_monto then raise exception 'El ITBIS no puede ser mayor que el monto de la compra'; end if;
  -- El mismo comprobante no se registra dos veces.
  if cartera_texto(p_referencia, 80) is not null and exists (
       select 1 from cartera_operaciones o
        where o.tipo = 'gasto' and o.estado in ('confirmada', 'pendiente')
          and lower(o.referencia) = lower(cartera_texto(p_referencia, 80))) then
    raise exception 'Ya hay un gasto con el comprobante "%"', cartera_texto(p_referencia, 80);
  end if;
  if p_monto > cartera_saldo(c.id) then
    raise exception 'La cuenta "%" solo tiene %', c.nombre, to_char(cartera_saldo(c.id), 'FM999,999,990.00');
  end if;
  select limite_aprobacion into lim from cartera_config;
  esperar := lim > 0 and p_monto > lim and not tiene_permiso('cartera_admin');

  insert into cartera_operaciones (numero, tipo, estado, fecha, monto, descripcion, referencia, comprobante, responsable,
                                   regla_id, clave, creado_por, creado_por_texto, itbis)
  values (cartera_nuevo_numero(), 'gasto', case when esperar then 'pendiente' else 'confirmada' end, f, p_monto,
          cartera_texto(p_descripcion, 300), cartera_texto(p_referencia, 80), cartera_texto(p_comprobante, 300),
          coalesce(cartera_texto(p_responsable, 80), cartera_nombre_usuario()), null,
          nullif(trim(coalesce(p_clave, '')), ''), auth.uid(), cartera_nombre_usuario(), p_itbis)
  returning * into op;
  -- La cuenta del gasto pendiente se guarda en su único renglón (aún sin mover dinero).
  insert into cartera_reparto_lineas (operacion_id, cuenta_id, monto) select op.id, c.id, p_monto where esperar;
  if not esperar then
    insert into cartera_movimientos (operacion_id, cuenta_id, monto) values (op.id, c.id, -p_monto);
  end if;
  return op;
end $$;

create or replace function cartera_preparar_reparto(p_base numeric, p_fecha date default null, p_nota text default null, p_usar_regla boolean default true)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  op      cartera_operaciones;
  reg     cartera_reglas;
  f       date;
  queda   numeric;
  resto   numeric;
  l       record;
  m       numeric;
  libre   numeric;
  t       record;
  falta   numeric;
begin
  if not tiene_permiso('cartera_admin') then raise exception 'Solo el administrador de la cartera reparte el dinero'; end if;
  perform cartera_turno();
  f := cartera_fecha_valida(p_fecha);
  libre := cartera_sin_repartir();
  if p_base is null or p_base <= 0 then raise exception 'Escribe cuánto se va a repartir'; end if;
  if p_base > libre then
    raise exception 'Solo hay % sin repartir: no se puede repartir %', to_char(libre, 'FM999,999,990.00'), to_char(p_base, 'FM999,999,990.00');
  end if;

  insert into cartera_operaciones (numero, tipo, estado, fecha, base, descripcion, creado_por, creado_por_texto)
  values (cartera_nuevo_numero(), 'reparto', 'borrador', f, p_base, cartera_texto(p_nota, 300), auth.uid(), cartera_nombre_usuario())
  returning * into op;

  if coalesce(p_usar_regla, true) then
    reg := cartera_regla_vigente(f);
    if reg.id is null then raise exception 'No hay una regla de reparto para esa fecha: crea una o reparte a mano'; end if;
    update cartera_operaciones set regla_id = reg.id where id = op.id;
    queda := p_base;
    -- 0) Impuestos primero (decidido por el dueño, 5-dic-2026):
    --    ITBIS = 18/118 de lo que se reparte (los precios traen el ITBIS incluido);
    --    anticipo y residuos = lo que falte del monto fijo de ese mes.
    for t in select c.id, c.impuesto from cartera_cuentas c where c.impuesto is not null and c.activa
              order by case c.impuesto when 'itbis' then 1 when 'anticipo' then 2 else 3 end loop
      if t.impuesto = 'itbis' then
        m := round(p_base * 18 / 118, 2);
      else
        select case t.impuesto when 'anticipo' then anticipo_mensual else residuos_mensual end into falta from cartera_config;
        falta := falta - coalesce((select sum(x.monto) from cartera_reparto_lineas x join cartera_operaciones o on o.id = x.operacion_id
                                    where x.cuenta_id = t.id and o.tipo = 'reparto' and o.estado = 'confirmada'
                                      and date_trunc('month', o.fecha) = date_trunc('month', f)), 0);
        m := greatest(falta, 0);
      end if;
      m := least(m, queda);
      queda := queda - m;
      insert into cartera_reparto_lineas (operacion_id, cuenta_id, monto) values (op.id, t.id, m);
    end loop;
    -- 1) montos fijos, en el orden de las cuentas, mientras alcance
    for l in select rl.*, c.orden from cartera_regla_lineas rl join cartera_cuentas c on c.id = rl.cuenta_id
              where rl.regla_id = reg.id and c.activa order by c.orden, c.nombre loop
      m := least(l.monto_fijo, queda);
      queda := queda - m;
      insert into cartera_reparto_lineas (operacion_id, cuenta_id, porcentaje, monto_fijo, monto)
      values (op.id, l.cuenta_id, l.porcentaje, l.monto_fijo, m)
      on conflict (operacion_id, cuenta_id) do update
        set porcentaje = excluded.porcentaje, monto_fijo = excluded.monto_fijo, monto = cartera_reparto_lineas.monto + excluded.monto;
    end loop;
    -- 2) porcentajes sobre lo que quedó después de los fijos
    resto := queda;
    update cartera_reparto_lineas set monto = monto + trunc(resto * porcentaje / 100, 2)
     where operacion_id = op.id and porcentaje > 0;
  end if;
  update cartera_operaciones set monto = (select coalesce(sum(monto), 0) from cartera_reparto_lineas where operacion_id = op.id)
   where id = op.id;
  return op.id;
end $$;

create or replace function cartera_resumen(p_desde date, p_hasta date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  cfg   cartera_config;
  res   jsonb;
begin
  perform cartera_exigir('cartera_ver');
  select * into cfg from cartera_config;
  with ops as (
    select o.* from cartera_operaciones o where o.fecha between p_desde and p_hasta
  ), mov as (
    select m.*, o.tipo from cartera_movimientos m join ops o on o.id = m.operacion_id
  ), por_cuenta as (
    select c.id, c.nombre, c.descripcion, c.activa, c.orden, c.impuesto,
           cartera_saldo(c.id) as saldo,
           coalesce((select sum(m.monto) from cartera_movimientos m join cartera_operaciones o on o.id = m.operacion_id
                      where m.cuenta_id = c.id and m.monto > 0 and o.tipo = 'reparto'), 0)
         - coalesce((select sum(-m.monto) from cartera_movimientos m join cartera_operaciones o on o.id = m.operacion_id
                      join cartera_operaciones orig on orig.id = o.revierte
                      where m.cuenta_id = c.id and o.tipo = 'reverso' and orig.tipo = 'reparto'), 0) as recibido_total,
           coalesce((select sum(-m.monto) from cartera_movimientos m join cartera_operaciones o on o.id = m.operacion_id
                      where m.cuenta_id = c.id and o.tipo = 'gasto'), 0)
         - coalesce((select sum(m.monto) from cartera_movimientos m join cartera_operaciones o on o.id = m.operacion_id
                      join cartera_operaciones orig on orig.id = o.revierte
                      where m.cuenta_id = c.id and o.tipo = 'reverso' and orig.tipo = 'gasto'), 0) as gastado_total,
           coalesce((select sum(monto) from mov where cuenta_id = c.id and tipo = 'reparto'), 0) as recibido,
           coalesce((select sum(-monto) from mov where cuenta_id = c.id and tipo = 'gasto'), 0) as gastado,
           coalesce((select sum(monto) from mov where cuenta_id = c.id and tipo = 'transferencia'), 0) as transferido,
           (select jsonb_build_object('porcentaje', rl.porcentaje, 'monto_fijo', rl.monto_fijo)
              from cartera_regla_lineas rl where rl.cuenta_id = c.id and rl.regla_id = (cartera_regla_vigente(cartera_hoy())).id) as regla
      from cartera_cuentas c
  )
  select jsonb_build_object(
    'desde', p_desde, 'hasta', p_hasta, 'inicio', cfg.inicio, 'config', to_jsonb(cfg),
    'ingresos', cartera_ingresos_entre(p_desde, p_hasta),
    'repartido', coalesce((select sum(monto) from mov where tipo = 'reparto' and monto > 0), 0)
               - coalesce((select sum(m.monto) from cartera_movimientos m join cartera_operaciones o on o.id = m.operacion_id
                            join cartera_operaciones orig on orig.id = o.revierte
                            where o.fecha between p_desde and p_hasta and o.tipo = 'reverso' and orig.tipo = 'reparto' and m.cuenta_id is null), 0),
    'gastado', coalesce((select sum(-monto) from mov where tipo = 'gasto'), 0)
             - coalesce((select sum(m.monto) from cartera_movimientos m join cartera_operaciones o on o.id = m.operacion_id
                          join cartera_operaciones orig on orig.id = o.revierte
                          where o.fecha between p_desde and p_hasta and o.tipo = 'reverso' and orig.tipo = 'gasto'), 0),
    'devuelto', coalesce((select sum(monto) from ops where tipo = 'devolucion' and estado in ('confirmada', 'revertida')), 0)
              - coalesce((select sum(o.monto) from ops o join cartera_operaciones orig on orig.id = o.revierte where o.tipo = 'reverso' and orig.tipo = 'devolucion'), 0),
    'sin_repartir', cartera_sin_repartir(),
    'en_cuentas', coalesce((select sum(monto) from cartera_movimientos where cuenta_id is not null), 0),
    'disponible', cartera_sin_repartir() + coalesce((select sum(monto) from cartera_movimientos where cuenta_id is not null), 0),
    'ingresos_total', cartera_ingresos_entre(date '1900-01-01', date '2999-12-31'),
    'pendientes', (select count(*) from cartera_operaciones where estado = 'pendiente'),
    'hay_operaciones', exists (select 1 from cartera_operaciones where estado in ('confirmada', 'revertida', 'pendiente')),
    'borradores', (select count(*) from cartera_operaciones where estado = 'borrador'),
    'cuentas', coalesce((select jsonb_agg(to_jsonb(p) order by p.activa desc, p.orden, p.nombre) from por_cuenta p), '[]'::jsonb),
    'regla', (select jsonb_build_object('id', r.id, 'vigente_desde', r.vigente_desde, 'nota', r.nota,
                                        'suma', (select coalesce(sum(porcentaje), 0) from cartera_regla_lineas where regla_id = r.id))
                from cartera_reglas r where r.id = (cartera_regla_vigente(cartera_hoy())).id),
    'reglas_futuras', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'vigente_desde', r.vigente_desde) order by r.vigente_desde)
                                  from cartera_reglas r where r.vigente_desde > cartera_hoy()), '[]'::jsonb)
  ) into res;
  return res;
end $$;

-- Una cuenta de impuesto no se borra (se puede desactivar).
create or replace function cartera_no_borrar_impuesto()
returns trigger language plpgsql as $$
begin
  if old.impuesto is not null then raise exception 'La cuenta «%» es de impuestos: no se borra, se desactiva', old.nombre; end if;
  return old;
end $$;
drop trigger if exists trg_no_borrar_impuesto on cartera_cuentas;
create trigger trg_no_borrar_impuesto before delete on cartera_cuentas
for each row execute function cartera_no_borrar_impuesto();

-- Impuestos del mes: ITBIS de ventas − ITBIS de compras, y lo que hay apartado.
create or replace function cartera_impuestos(p_mes date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  mes   date := date_trunc('month', p_mes)::date;
  ini   timestamptz := (date_trunc('month', p_mes)::timestamp) at time zone 'America/Santo_Domingo';
  fin   timestamptz := ((date_trunc('month', p_mes) + interval '1 month')::timestamp) at time zone 'America/Santo_Domingo';
  cfg   cartera_config;
  v     record;
  itbis numeric;
  comp  record;
  pagar numeric;
begin
  perform cartera_exigir('cartera_ver');
  select * into cfg from cartera_config;
  select count(*) pedidos,
         coalesce(sum(o.subtotal - o.descuento), 0) productos
    into v
    from orders o
   where o.created_at >= ini and o.created_at < fin and o.status <> 'cancelado';
  itbis := round(v.productos * 18 / 118, 2);
  -- Compras del mes con ITBIS (gastos hechos; los revertidos no cuentan).
  select count(*) compras, coalesce(sum(o.itbis), 0) itbis
    into comp
    from cartera_operaciones o
   where o.tipo = 'gasto' and o.estado = 'confirmada' and o.itbis > 0
     and o.fecha >= mes and o.fecha < (mes + interval '1 month')::date;
  pagar := greatest(itbis - comp.itbis, 0);
  return jsonb_build_object(
    'mes', mes,
    'pedidos', v.pedidos,
    'vendido', v.productos,
    'sin_itbis', v.productos - itbis,
    'itbis_ventas', itbis,
    'compras', comp.compras,
    'itbis_compras', comp.itbis,
    'saldo_a_favor', greatest(comp.itbis - itbis, 0),
    'itbis', pagar,
    'itbis_vence', cartera_dia_habil((mes + interval '1 month')::date + 19),
    'anticipo', cfg.anticipo_mensual,
    'anticipo_vence', cartera_dia_habil((mes + interval '1 month')::date + 14),
    'total_dgii', pagar + cfg.anticipo_mensual,
    'residuos', cfg.residuos_mensual,
    'total_mes', pagar + cfg.anticipo_mensual + cfg.residuos_mensual,
    'apartado', coalesce((select jsonb_object_agg(c.impuesto, jsonb_build_object('id', c.id, 'nombre', c.nombre, 'saldo', cartera_saldo(c.id), 'activa', c.activa))
                            from cartera_cuentas c where c.impuesto is not null), '{}'::jsonb)
  );
end $$;

revoke all on function cartera_gasto(uuid, numeric, date, text, text, text, text, text, numeric) from public, anon;
grant execute on function cartera_gasto(uuid, numeric, date, text, text, text, text, text, numeric) to authenticated;
revoke all on function cartera_impuestos(date) from public, anon;
grant execute on function cartera_impuestos(date) to authenticated;
