-- ============================================================
-- IMPUESTOS DEL MES (pestaña «Impuestos» de la Cartera)
--
-- Decidido por el dueño (5-dic-2026):
--   · ITBIS por lo VENDIDO en el mes (pedidos no cancelados, por su fecha).
--     Keraven vende con el ITBIS incluido: ITBIS = venta × 18/118.
--     Se calcula sobre los productos (subtotal − descuento); el envío va aparte.
--   · Anticipo: monto fijo al mes que le da la DGII (RD$181).
--   · Residuos sólidos (ayuntamiento): monto fijo al mes; 0 hasta que él lo diga.
-- Vencimientos de la DGII (a confirmar con el contador): ITBIS (IT-1) el 20
-- del mes siguiente y anticipo el 15; si cae sábado o domingo, el lunes.
-- Solo informa: no mueve dinero.
-- ============================================================
alter table cartera_config add column if not exists anticipo_mensual numeric(12,2) not null default 181 check (anticipo_mensual >= 0);
alter table cartera_config add column if not exists residuos_mensual numeric(12,2) not null default 0 check (residuos_mensual >= 0);

create or replace function cartera_guardar_impuestos(p_anticipo numeric, p_residuos numeric)
returns cartera_config language plpgsql security definer set search_path = public as $$
declare c cartera_config;
begin
  if not tiene_permiso('cartera_admin') then raise exception 'Solo el administrador de la cartera cambia estos montos'; end if;
  if p_anticipo is null or p_anticipo < 0 or p_residuos is null or p_residuos < 0 then raise exception 'Los montos no pueden ser negativos'; end if;
  update cartera_config set anticipo_mensual = p_anticipo, residuos_mensual = p_residuos,
         actualizado_por = auth.uid(), actualizado_en = now()
   where id = 1 returning * into c;
  return c;
end $$;

-- Día hábil: si cae sábado o domingo, pasa al lunes.
create or replace function cartera_dia_habil(d date) returns date language sql immutable as $$
  select case extract(isodow from d) when 6 then d + 2 when 7 then d + 1 else d end
$$;

create or replace function cartera_impuestos(p_mes date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  mes   date := date_trunc('month', p_mes)::date;
  ini   timestamptz := (date_trunc('month', p_mes)::timestamp) at time zone 'America/Santo_Domingo';
  fin   timestamptz := ((date_trunc('month', p_mes) + interval '1 month')::timestamp) at time zone 'America/Santo_Domingo';
  cfg   cartera_config;
  v     record;
  itbis numeric;
begin
  perform cartera_exigir('cartera_ver');
  select * into cfg from cartera_config;
  select count(*) pedidos,
         coalesce(sum(o.subtotal - o.descuento), 0) productos
    into v
    from orders o
   where o.created_at >= ini and o.created_at < fin and o.status <> 'cancelado';
  itbis := round(v.productos * 18 / 118, 2);
  return jsonb_build_object(
    'mes', mes,
    'pedidos', v.pedidos,
    'vendido', v.productos,
    'sin_itbis', v.productos - itbis,
    'itbis', itbis,
    'itbis_vence', cartera_dia_habil((mes + interval '1 month')::date + 19),
    'anticipo', cfg.anticipo_mensual,
    'anticipo_vence', cartera_dia_habil((mes + interval '1 month')::date + 14),
    'total_dgii', itbis + cfg.anticipo_mensual,
    'residuos', cfg.residuos_mensual,
    'total_mes', itbis + cfg.anticipo_mensual + cfg.residuos_mensual
  );
end $$;

revoke all on function cartera_guardar_impuestos(numeric, numeric) from public, anon;
grant execute on function cartera_guardar_impuestos(numeric, numeric) to authenticated;
revoke all on function cartera_impuestos(date) from public, anon;
grant execute on function cartera_impuestos(date) to authenticated;
