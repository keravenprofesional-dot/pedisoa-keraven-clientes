-- ============================================================
-- CARTERA FINANCIERA
--
-- Reparte el dinero que de verdad entra a Keraven entre fondos internos
-- (cuentas) que crea el administrador, y lleva lo que se gasta de cada uno.
--
-- DE DÓNDE SALE EL INGRESO
--   El ingreso es el dinero cobrado: cada abono CONFIRMADO en
--   pagos_reportados (por la fecha en que se confirmó, hora de RD).
--   No se copia a ninguna parte: se lee en vivo, así nunca se duplica.
--   Los descuentos ya bajan el total antes de cobrar: no tocan el ingreso.
--   Solo cuenta lo cobrado desde la fecha de inicio de la cartera.
--   Un pedido cancelado que ya se cobró sigue siendo ingreso hasta que se
--   registra la DEVOLUCIÓN (que es cuando el dinero sale de verdad).
--
-- CÓMO SE GUARDA EL DINERO
--   cartera_operaciones = cada cosa que se hace (reparto, gasto,
--   transferencia, devolución, reverso), con quién, cuándo y su número.
--   cartera_movimientos = lo que cada operación suma o resta a cada cuenta.
--   cuenta_id vacío = "sin repartir" (el dinero que entró y aún no se
--   asignó a ninguna cuenta).
--     · repartir:     − sin repartir, + cada cuenta  (no es ingreso nuevo)
--     · gasto:        − la cuenta
--     · transferir:   − una cuenta, + la otra       (el total no cambia)
--     · devolución:   − sin repartir (o la cuenta que se diga)
--     · reverso:      lo contrario de la operación que anula
--   Saldo de una cuenta = suma de sus movimientos.
--   Sin repartir = ingresos − lo repartido + lo devuelto a sin repartir.
--   Nada de esto se edita ni se borra: un error se corrige con un reverso.
--
-- REGLAS DE REPARTO
--   cartera_reglas: porcentajes y montos fijos por cuenta, con la fecha
--   desde la que valen. Un reparto copia la regla en sus renglones al
--   prepararse: cambiar la regla nunca cambia un reparto ya hecho.
--   Primero se apartan los montos fijos; los porcentajes se aplican a lo
--   que queda. Si los porcentajes no suman 100, lo que sobra se queda sin
--   repartir (y la pantalla lo advierte).
--
-- PERMISOS NUEVOS
--   cartera_ver    → ver la cartera, sus saldos e historial
--   cartera_operar → registrar gastos, transferencias y devoluciones
--   cartera_admin  → cuentas, reglas, repartos, aprobar, reversos, ajustes
-- ============================================================

insert into pedidos_permisos (clave, descripcion, orden) values
  ('cartera_ver',    'Cartera: ver saldos, movimientos y reportes',                    110),
  ('cartera_operar', 'Cartera: registrar gastos, transferencias y devoluciones',       120),
  ('cartera_admin',  'Cartera: crear cuentas, reglas, repartir, aprobar y revertir',   130)
on conflict (clave) do nothing;

-- ---------- Ajustes ----------
create table if not exists cartera_config (
  id                 int primary key default 1 check (id = 1),
  inicio             date not null default date '2026-12-01',
  limite_aprobacion  numeric(12,2) not null default 0 check (limite_aprobacion >= 0),  -- 0 = no hace falta aprobar
  devoluciones       text not null default 'sin_repartir' check (devoluciones in ('sin_repartir', 'elegir')),
  actualizado_por    uuid,
  actualizado_en     timestamptz not null default now()
);
insert into cartera_config (id) values (1) on conflict (id) do nothing;
comment on column cartera_config.limite_aprobacion is 'Gastos por encima de este monto, hechos por quien no es administrador de la cartera, esperan aprobación. 0 = nunca.';
comment on column cartera_config.devoluciones is 'sin_repartir: la devolución sale de lo no repartido. elegir: quien la registra dice de qué cuenta sale.';

-- ---------- Cuentas ----------
create table if not exists cartera_cuentas (
  id              uuid primary key default gen_random_uuid(),
  nombre          text not null check (length(trim(nombre)) between 2 and 60),
  descripcion     text not null check (length(trim(descripcion)) between 3 and 300),
  activa          boolean not null default true,
  orden           int not null default 0,
  creado_por      uuid,
  creado_en       timestamptz not null default now(),
  actualizado_en  timestamptz not null default now()
);
create unique index if not exists cartera_cuentas_nombre on cartera_cuentas (lower(trim(nombre)));

-- ---------- Reglas de reparto (con fecha desde la que valen) ----------
create table if not exists cartera_reglas (
  id              uuid primary key default gen_random_uuid(),
  vigente_desde   date not null unique,
  nota            text,
  creado_por      uuid,
  creado_por_texto text,
  creado_en       timestamptz not null default now()
);
create table if not exists cartera_regla_lineas (
  regla_id    uuid not null references cartera_reglas(id) on delete cascade,
  cuenta_id   uuid not null references cartera_cuentas(id) on delete cascade,
  porcentaje  numeric(5,2) not null default 0 check (porcentaje between 0 and 100),
  monto_fijo  numeric(12,2) not null default 0 check (monto_fijo >= 0),
  primary key (regla_id, cuenta_id)
);

-- ---------- Operaciones y movimientos ----------
create sequence if not exists cartera_numero_seq;

create table if not exists cartera_operaciones (
  id               uuid primary key default gen_random_uuid(),
  numero           text not null unique,
  tipo             text not null check (tipo in ('reparto', 'gasto', 'transferencia', 'devolucion', 'reverso')),
  estado           text not null check (estado in ('borrador', 'pendiente', 'confirmada', 'rechazada', 'revertida')),
  fecha            date not null,
  monto            numeric(12,2) not null default 0 check (monto >= 0),
  descripcion      text,
  referencia       text,
  comprobante      text,               -- ruta en el depósito privado 'comprobantes'
  responsable      text,
  order_id         uuid references orders(id) on delete set null,   -- devolución de un pedido
  regla_id         uuid references cartera_reglas(id) on delete set null,
  base             numeric(12,2),      -- reparto: cuánto se iba a repartir
  revierte         uuid unique references cartera_operaciones(id),
  motivo           text,               -- motivo del reverso o del rechazo
  clave            text unique,        -- la manda la pantalla: un doble toque no la repite
  creado_por       uuid,
  creado_por_texto text,
  creado_en        timestamptz not null default now(),
  decidido_por     uuid,
  decidido_por_texto text,
  decidido_en      timestamptz,
  revertido_por    uuid,
  revertido_por_texto text,
  revertido_en     timestamptz
);
create index if not exists cartera_op_fecha on cartera_operaciones (fecha, creado_en);

create table if not exists cartera_reparto_lineas (
  operacion_id uuid not null references cartera_operaciones(id) on delete cascade,
  cuenta_id    uuid not null references cartera_cuentas(id),
  porcentaje   numeric(5,2) not null default 0,   -- copia de la regla al preparar
  monto_fijo   numeric(12,2) not null default 0,  -- copia de la regla al preparar
  monto        numeric(12,2) not null default 0 check (monto >= 0),
  primary key (operacion_id, cuenta_id)
);

create table if not exists cartera_movimientos (
  id           bigserial primary key,
  operacion_id uuid not null references cartera_operaciones(id),
  cuenta_id    uuid references cartera_cuentas(id),   -- vacío = sin repartir
  monto        numeric(12,2) not null check (monto <> 0),
  creado_en    timestamptz not null default now()
);
create index if not exists cartera_mov_cuenta on cartera_movimientos (cuenta_id);
create index if not exists cartera_mov_op on cartera_movimientos (operacion_id);

-- ---------- Auditoría ----------
create table if not exists cartera_auditoria (
  id          bigserial primary key,
  tabla       text not null,
  registro    text not null,
  accion      text not null,
  antes       jsonb,
  despues     jsonb,
  quien       uuid,
  quien_texto text,
  cuando      timestamptz not null default now()
);

create or replace function cartera_anotar()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  j jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
begin
  insert into cartera_auditoria (tabla, registro, accion, antes, despues, quien, quien_texto)
  values (tg_table_name,
          coalesce(j->>'id', (j->>'regla_id') || '/' || (j->>'cuenta_id'), (j->>'operacion_id') || '/' || (j->>'cuenta_id'), '?'),
          lower(tg_op),
          case when tg_op <> 'INSERT' then to_jsonb(old) end,
          case when tg_op <> 'DELETE' then to_jsonb(new) end,
          auth.uid(), (select full_name from profiles where id = auth.uid()));
  return null;
end $$;
revoke all on function cartera_anotar() from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['cartera_config', 'cartera_cuentas', 'cartera_reglas', 'cartera_regla_lineas',
                           'cartera_operaciones', 'cartera_reparto_lineas']
  loop
    execute format('drop trigger if exists trg_anotar on %I', t);
    execute format('create trigger trg_anotar after insert or update or delete on %I for each row execute function cartera_anotar()', t);
  end loop;
end $$;

-- ---------- Lo confirmado no se toca ----------
create or replace function cartera_movimiento_fijo()
returns trigger language plpgsql as $$
begin
  raise exception 'Los movimientos de la cartera no se cambian ni se borran: se corrigen con un reverso';
end $$;
drop trigger if exists trg_mov_fijo on cartera_movimientos;
create trigger trg_mov_fijo before update or delete on cartera_movimientos
for each row execute function cartera_movimiento_fijo();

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
       new.responsable, new.order_id, new.creado_por, new.creado_en, new.clave, new.revierte, new.base)
       is distinct from
      (old.numero, old.tipo, old.fecha, old.monto, old.descripcion, old.referencia, old.comprobante,
       old.responsable, old.order_id, old.creado_por, old.creado_en, old.clave, old.revierte, old.base) then
    raise exception 'Los datos de una operación ya hecha no se cambian';
  end if;
  return new;
end $$;
drop trigger if exists trg_op_fija on cartera_operaciones;
create trigger trg_op_fija before update or delete on cartera_operaciones
for each row execute function cartera_operacion_fija();

create or replace function cartera_lineas_fijas()
returns trigger language plpgsql as $$
declare o cartera_operaciones;
begin
  select * into o from cartera_operaciones where id = case when tg_op = 'DELETE' then old.operacion_id else new.operacion_id end;
  -- Se cambian solo en un borrador. Excepción: el renglón con la cuenta de un gasto que espera aprobación.
  if o.id is not null and o.estado <> 'borrador' and not (o.tipo = 'gasto' and tg_op = 'INSERT' and o.estado = 'pendiente') then
    raise exception 'Un reparto ya confirmado no se cambia: se corrige con un reverso';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
drop trigger if exists trg_lineas_fijas on cartera_reparto_lineas;
create trigger trg_lineas_fijas before insert or update or delete on cartera_reparto_lineas
for each row execute function cartera_lineas_fijas();

-- ---------- Quién puede ver / escribir ----------
-- Nadie escribe directo en las tablas: todo pasa por las funciones de abajo.
do $$
declare t text;
begin
  foreach t in array array['cartera_config', 'cartera_cuentas', 'cartera_reglas', 'cartera_regla_lineas',
                           'cartera_operaciones', 'cartera_reparto_lineas', 'cartera_movimientos', 'cartera_auditoria']
  loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke all on %I from anon', t);
    execute format('revoke insert, update, delete, truncate on %I from authenticated', t);
    execute format('drop policy if exists cartera_leer on %I', t);
    execute format('create policy cartera_leer on %I for select to authenticated using (tiene_permiso(''cartera_ver'') or tiene_permiso(''cartera_admin''))', t);
  end loop;
end $$;
revoke all on sequence cartera_numero_seq from anon, authenticated;

-- ---------- Ayudantes ----------
create or replace function cartera_hoy() returns date language sql stable as $$
  select (now() at time zone 'America/Santo_Domingo')::date
$$;

create or replace function cartera_nombre_usuario() returns text language sql stable security definer set search_path = public as $$
  select full_name from profiles where id = auth.uid()
$$;

-- Ingresos (dinero cobrado) entre dos fechas, según los ajustes.
create or replace function cartera_ingresos_entre(p_desde date, p_hasta date)
returns numeric language sql stable security definer set search_path = public as $$
  select coalesce(sum(r.monto), 0)
    from pagos_reportados r
    cross join cartera_config c
   where r.estado = 'confirmado'
     and (coalesce(r.confirmado_en, r.creado_en) at time zone 'America/Santo_Domingo')::date
         between greatest(p_desde, c.inicio) and p_hasta
$$;

create or replace function cartera_saldo(p_cuenta uuid)
returns numeric language sql stable security definer set search_path = public as $$
  select coalesce(sum(monto), 0) from cartera_movimientos where cuenta_id = p_cuenta
$$;

-- Sin repartir = ingresos hasta hoy + lo que entró o salió de "sin repartir".
create or replace function cartera_sin_repartir()
returns numeric language sql stable security definer set search_path = public as $$
  select cartera_ingresos_entre(date '1900-01-01', date '2999-12-31')
       + coalesce((select sum(monto) from cartera_movimientos where cuenta_id is null), 0)
$$;

-- Hasta el fin del día: para que dos operaciones no se crucen.
create or replace function cartera_turno() returns void language sql security definer set search_path = public as $$
  select pg_advisory_xact_lock(hashtext('cartera_financiera'))
$$;

create or replace function cartera_exigir(p text) returns void language plpgsql stable security definer set search_path = public as $$
begin
  if not (tiene_permiso(p) or tiene_permiso('cartera_admin')) then
    raise exception 'No tienes permiso para esto en la cartera';
  end if;
end $$;

create or replace function cartera_nuevo_numero() returns text language sql security definer set search_path = public as $$
  select 'CF-' || lpad(nextval('cartera_numero_seq')::text, 6, '0')
$$;

create or replace function cartera_fecha_valida(p_fecha date) returns date language plpgsql stable security definer set search_path = public as $$
declare f date := coalesce(p_fecha, cartera_hoy());
begin
  if f > cartera_hoy() then raise exception 'La fecha no puede ser futura'; end if;
  if f < (select inicio from cartera_config) then
    raise exception 'La fecha es anterior al inicio de la cartera (%)', to_char((select inicio from cartera_config), 'DD/MM/YYYY');
  end if;
  return f;
end $$;

create or replace function cartera_cuenta_viva(p_cuenta uuid) returns cartera_cuentas language plpgsql stable security definer set search_path = public as $$
declare c cartera_cuentas;
begin
  select * into c from cartera_cuentas where id = p_cuenta;
  if c.id is null then raise exception 'Cuenta no encontrada'; end if;
  if not c.activa then raise exception 'La cuenta "%" está desactivada', c.nombre; end if;
  return c;
end $$;

create or replace function cartera_texto(p text, largo int) returns text language sql immutable as $$
  select nullif(left(trim(coalesce(p, '')), largo), '')
$$;

-- Clave repetida = el mismo toque llegó dos veces: devuelve la operación ya hecha.
create or replace function cartera_ya_hecha(p_clave text) returns cartera_operaciones language sql stable security definer set search_path = public as $$
  select * from cartera_operaciones where clave = nullif(trim(coalesce(p_clave, '')), '')
$$;

-- ---------- Ajustes ----------
create or replace function cartera_guardar_config(p_inicio date, p_limite numeric, p_devoluciones text)
returns cartera_config language plpgsql security definer set search_path = public as $$
declare c cartera_config;
begin
  if not tiene_permiso('cartera_admin') then raise exception 'Solo el administrador de la cartera cambia los ajustes'; end if;
  perform cartera_turno();
  select * into c from cartera_config where id = 1 for update;
  if p_inicio is distinct from c.inicio and exists (select 1 from cartera_operaciones where estado in ('confirmada', 'revertida', 'pendiente')) then
    raise exception 'La fecha de inicio ya no se cambia: la cartera tiene operaciones hechas';
  end if;
  if p_inicio > cartera_hoy() then raise exception 'La fecha de inicio no puede ser futura'; end if;
  update cartera_config
     set inicio = coalesce(p_inicio, inicio),
         limite_aprobacion = coalesce(p_limite, limite_aprobacion),
         devoluciones = coalesce(p_devoluciones, devoluciones),
         actualizado_por = auth.uid(), actualizado_en = now()
   where id = 1 returning * into c;
  return c;
end $$;

-- ---------- Cuentas ----------
create or replace function cartera_guardar_cuenta(p_id uuid, p_nombre text, p_descripcion text, p_activa boolean default true)
returns cartera_cuentas language plpgsql security definer set search_path = public as $$
declare c cartera_cuentas;
begin
  if not tiene_permiso('cartera_admin') then raise exception 'Solo el administrador de la cartera maneja las cuentas'; end if;
  if cartera_texto(p_nombre, 60) is null or length(trim(p_nombre)) < 2 then raise exception 'Escribe el nombre de la cuenta'; end if;
  if cartera_texto(p_descripcion, 300) is null or length(trim(p_descripcion)) < 3 then raise exception 'Escribe para qué se usa el dinero de esta cuenta'; end if;
  if exists (select 1 from cartera_cuentas where lower(trim(nombre)) = lower(trim(p_nombre)) and id is distinct from p_id) then
    raise exception 'Ya hay una cuenta con ese nombre';
  end if;
  if p_id is null then
    insert into cartera_cuentas (nombre, descripcion, activa, orden, creado_por)
    values (trim(p_nombre), trim(p_descripcion), coalesce(p_activa, true),
            coalesce((select max(orden) from cartera_cuentas), 0) + 10, auth.uid())
    returning * into c;
  else
    update cartera_cuentas
       set nombre = trim(p_nombre), descripcion = trim(p_descripcion), activa = coalesce(p_activa, activa), actualizado_en = now()
     where id = p_id returning * into c;
    if c.id is null then raise exception 'Cuenta no encontrada'; end if;
  end if;
  return c;
end $$;

-- Borrar solo si nunca tuvo dinero (si lo tuvo, se desactiva).
create or replace function cartera_borrar_cuenta(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not tiene_permiso('cartera_admin') then raise exception 'Solo el administrador de la cartera maneja las cuentas'; end if;
  perform cartera_turno();
  if not exists (select 1 from cartera_cuentas where id = p_id) then raise exception 'Cuenta no encontrada'; end if;
  -- Renglones de repartos (también borradores) y gastos pendientes cuentan como movimiento.
  if exists (select 1 from cartera_movimientos where cuenta_id = p_id)
     or exists (select 1 from cartera_reparto_lineas where cuenta_id = p_id) then
    raise exception 'Esta cuenta ya tuvo movimientos: no se borra, se desactiva';
  end if;
  delete from cartera_cuentas where id = p_id;
end $$;

-- ---------- Reglas ----------
-- p_lineas: [{cuenta_id, porcentaje, monto_fijo}]. Devuelve la regla y la suma de porcentajes.
create or replace function cartera_guardar_regla(p_vigente_desde date, p_lineas jsonb, p_nota text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r      cartera_reglas;
  l      jsonb;
  suma   numeric := 0;
  pct    numeric;
  fijo   numeric;
  desde  date := date_trunc('month', coalesce(p_vigente_desde, cartera_hoy()))::date;
begin
  if not tiene_permiso('cartera_admin') then raise exception 'Solo el administrador de la cartera cambia las reglas'; end if;
  perform cartera_turno();
  if p_vigente_desde is not null and p_vigente_desde <> desde then
    raise exception 'Las reglas empiezan el día 1 de un mes';
  end if;
  if desde < date_trunc('month', cartera_hoy())::date then
    raise exception 'Una regla no puede empezar en un mes pasado: lo ya repartido no se cambia';
  end if;
  if jsonb_typeof(p_lineas) <> 'array' then raise exception 'Faltan los porcentajes'; end if;

  for l in select * from jsonb_array_elements(p_lineas) loop
    pct := coalesce((l->>'porcentaje')::numeric, 0);
    fijo := coalesce((l->>'monto_fijo')::numeric, 0);
    if pct < 0 or pct > 100 then raise exception 'Cada porcentaje va de 0 a 100'; end if;
    if fijo < 0 then raise exception 'El monto fijo no puede ser negativo'; end if;
    if round(pct, 2) <> pct then raise exception 'El porcentaje lleva como mucho 2 decimales'; end if;
    if not exists (select 1 from cartera_cuentas where id = (l->>'cuenta_id')::uuid) then raise exception 'Cuenta no encontrada'; end if;
    suma := suma + pct;
  end loop;
  if suma > 100 then raise exception 'Los porcentajes suman % %%: no pueden pasar de 100', suma; end if;

  -- La regla de ese mes se reemplaza (no afecta repartos ya hechos: guardan su copia).
  insert into cartera_reglas (vigente_desde, nota, creado_por, creado_por_texto)
  values (desde, cartera_texto(p_nota, 300), auth.uid(), cartera_nombre_usuario())
  on conflict (vigente_desde) do update
     set nota = excluded.nota, creado_por = excluded.creado_por, creado_por_texto = excluded.creado_por_texto, creado_en = now()
  returning * into r;
  delete from cartera_regla_lineas where regla_id = r.id;
  insert into cartera_regla_lineas (regla_id, cuenta_id, porcentaje, monto_fijo)
  select r.id, (x->>'cuenta_id')::uuid, coalesce((x->>'porcentaje')::numeric, 0), coalesce((x->>'monto_fijo')::numeric, 0)
    from jsonb_array_elements(p_lineas) x
   where coalesce((x->>'porcentaje')::numeric, 0) > 0 or coalesce((x->>'monto_fijo')::numeric, 0) > 0;
  return jsonb_build_object('regla', to_jsonb(r), 'suma_porcentajes', suma);
end $$;

create or replace function cartera_regla_vigente(p_fecha date)
returns cartera_reglas language sql stable security definer set search_path = public as $$
  select * from cartera_reglas where vigente_desde <= p_fecha order by vigente_desde desc limit 1
$$;

-- ---------- Repartos ----------
-- Prepara un borrador. Con regla: fijos primero, porcentajes sobre lo que queda.
-- Sin regla (p_usar_regla = false): sin renglones; se ponen a mano con cartera_cambiar_linea.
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
    -- 1) montos fijos, en el orden de las cuentas, mientras alcance
    queda := p_base;
    for l in select rl.*, c.orden from cartera_regla_lineas rl join cartera_cuentas c on c.id = rl.cuenta_id
              where rl.regla_id = reg.id and c.activa order by c.orden, c.nombre loop
      m := least(l.monto_fijo, queda);
      queda := queda - m;
      insert into cartera_reparto_lineas (operacion_id, cuenta_id, porcentaje, monto_fijo, monto)
      values (op.id, l.cuenta_id, l.porcentaje, l.monto_fijo, m);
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

-- Cambiar a mano lo que le toca a una cuenta en un borrador (o agregarla).
create or replace function cartera_cambiar_linea(p_reparto uuid, p_cuenta uuid, p_monto numeric)
returns void language plpgsql security definer set search_path = public as $$
declare op cartera_operaciones;
begin
  if not tiene_permiso('cartera_admin') then raise exception 'Solo el administrador de la cartera reparte el dinero'; end if;
  select * into op from cartera_operaciones where id = p_reparto and tipo = 'reparto' for update;
  if op.id is null then raise exception 'Reparto no encontrado'; end if;
  if op.estado <> 'borrador' then raise exception 'Este reparto ya fue confirmado: no se cambia'; end if;
  if p_monto is null or p_monto < 0 then raise exception 'El monto no puede ser negativo'; end if;
  if round(p_monto, 2) <> p_monto then raise exception 'El monto lleva como mucho 2 decimales'; end if;
  -- Poner 0 a una cuenta que no estaba no deja rastro.
  if p_monto = 0 and not exists (select 1 from cartera_reparto_lineas where operacion_id = p_reparto and cuenta_id = p_cuenta) then
    return;
  end if;
  perform cartera_cuenta_viva(p_cuenta);
  insert into cartera_reparto_lineas (operacion_id, cuenta_id, monto) values (p_reparto, p_cuenta, p_monto)
  on conflict (operacion_id, cuenta_id) do update set monto = excluded.monto;
  update cartera_operaciones set monto = (select coalesce(sum(monto), 0) from cartera_reparto_lineas where operacion_id = p_reparto)
   where id = p_reparto;
end $$;

create or replace function cartera_descartar_reparto(p_reparto uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not tiene_permiso('cartera_admin') then raise exception 'Solo el administrador de la cartera reparte el dinero'; end if;
  if not exists (select 1 from cartera_operaciones where id = p_reparto and tipo = 'reparto' and estado = 'borrador') then
    raise exception 'Solo se descarta un reparto que no se ha confirmado';
  end if;
  delete from cartera_operaciones where id = p_reparto;
end $$;

create or replace function cartera_confirmar_reparto(p_reparto uuid)
returns cartera_operaciones language plpgsql security definer set search_path = public as $$
declare
  op    cartera_operaciones;
  total numeric;
  libre numeric;
  mala  text;
begin
  if not tiene_permiso('cartera_admin') then raise exception 'Solo el administrador de la cartera reparte el dinero'; end if;
  perform cartera_turno();
  select * into op from cartera_operaciones where id = p_reparto and tipo = 'reparto' for update;
  if op.id is null then raise exception 'Reparto no encontrado'; end if;
  if op.estado <> 'borrador' then raise exception 'Este reparto ya fue %', op.estado; end if;
  select coalesce(sum(monto), 0) into total from cartera_reparto_lineas where operacion_id = op.id;
  if total <= 0 then raise exception 'El reparto está en cero: pon cuánto va a cada cuenta'; end if;
  select string_agg(c.nombre, ', ') into mala from cartera_reparto_lineas l join cartera_cuentas c on c.id = l.cuenta_id
   where l.operacion_id = op.id and l.monto > 0 and not c.activa;
  if mala is not null then raise exception 'Estas cuentas están desactivadas: %', mala; end if;
  libre := cartera_sin_repartir();
  if total > libre then
    raise exception 'Solo hay % sin repartir: no se puede repartir %', to_char(libre, 'FM999,999,990.00'), to_char(total, 'FM999,999,990.00');
  end if;

  insert into cartera_movimientos (operacion_id, cuenta_id, monto)
  select op.id, cuenta_id, monto from cartera_reparto_lineas where operacion_id = op.id and monto > 0;
  insert into cartera_movimientos (operacion_id, cuenta_id, monto) values (op.id, null, -total);
  update cartera_operaciones
     set estado = 'confirmada', monto = total, decidido_por = auth.uid(), decidido_por_texto = cartera_nombre_usuario(), decidido_en = now()
   where id = op.id returning * into op;
  return op;
end $$;

-- ---------- Gastos ----------
create or replace function cartera_gasto(p_cuenta uuid, p_monto numeric, p_fecha date, p_descripcion text,
                                         p_responsable text default null, p_referencia text default null,
                                         p_comprobante text default null, p_clave text default null)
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
                                   regla_id, clave, creado_por, creado_por_texto)
  values (cartera_nuevo_numero(), 'gasto', case when esperar then 'pendiente' else 'confirmada' end, f, p_monto,
          cartera_texto(p_descripcion, 300), cartera_texto(p_referencia, 80), cartera_texto(p_comprobante, 300),
          coalesce(cartera_texto(p_responsable, 80), cartera_nombre_usuario()), null,
          nullif(trim(coalesce(p_clave, '')), ''), auth.uid(), cartera_nombre_usuario())
  returning * into op;
  -- La cuenta del gasto pendiente se guarda en su único renglón (aún sin mover dinero).
  insert into cartera_reparto_lineas (operacion_id, cuenta_id, monto) select op.id, c.id, p_monto where esperar;
  if not esperar then
    insert into cartera_movimientos (operacion_id, cuenta_id, monto) values (op.id, c.id, -p_monto);
  end if;
  return op;
end $$;

-- Aprobar o rechazar un gasto que esperaba.
create or replace function cartera_decidir_gasto(p_id uuid, p_aprobar boolean, p_nota text default null)
returns cartera_operaciones language plpgsql security definer set search_path = public as $$
declare
  op  cartera_operaciones;
  cta uuid;
  c   cartera_cuentas;
begin
  if not tiene_permiso('cartera_admin') then raise exception 'Solo el administrador de la cartera aprueba gastos'; end if;
  perform cartera_turno();
  select * into op from cartera_operaciones where id = p_id and tipo = 'gasto' for update;
  if op.id is null then raise exception 'Gasto no encontrado'; end if;
  if op.estado <> 'pendiente' then raise exception 'Este gasto ya fue %', op.estado; end if;
  select cuenta_id into cta from cartera_reparto_lineas where operacion_id = op.id;
  if p_aprobar then
    c := cartera_cuenta_viva(cta);
    if op.monto > cartera_saldo(cta) then
      raise exception 'La cuenta "%" ya no tiene para este gasto (tiene %)', c.nombre, to_char(cartera_saldo(cta), 'FM999,999,990.00');
    end if;
    insert into cartera_movimientos (operacion_id, cuenta_id, monto) values (op.id, cta, -op.monto);
  elsif cartera_texto(p_nota, 300) is null then
    raise exception 'Escribe por qué se rechaza';
  end if;
  update cartera_operaciones
     set estado = case when p_aprobar then 'confirmada' else 'rechazada' end,
         motivo = cartera_texto(p_nota, 300),
         decidido_por = auth.uid(), decidido_por_texto = cartera_nombre_usuario(), decidido_en = now()
   where id = op.id returning * into op;
  return op;
end $$;

-- ---------- Transferencias ----------
-- p_destino vacío = devolver a "sin repartir" (solo administrador).
create or replace function cartera_transferir(p_origen uuid, p_destino uuid, p_monto numeric, p_fecha date, p_motivo text, p_clave text default null)
returns cartera_operaciones language plpgsql security definer set search_path = public as $$
declare
  op  cartera_operaciones;
  o   cartera_cuentas;
  d   cartera_cuentas;
  f   date;
begin
  perform cartera_exigir('cartera_operar');
  op := cartera_ya_hecha(p_clave);
  if op.id is not null then return op; end if;
  perform cartera_turno();
  if p_destino is null and not tiene_permiso('cartera_admin') then
    raise exception 'Solo el administrador devuelve dinero a "sin repartir"';
  end if;
  if p_origen is null then raise exception 'Elige de qué cuenta sale el dinero'; end if;
  if p_origen = p_destino then raise exception 'La cuenta de origen y la de destino son la misma'; end if;
  select * into o from cartera_cuentas where id = p_origen;
  if o.id is null then raise exception 'Cuenta de origen no encontrada'; end if;
  if p_destino is not null then d := cartera_cuenta_viva(p_destino); end if;
  f := cartera_fecha_valida(p_fecha);
  if p_monto is null or p_monto <= 0 then raise exception 'Escribe cuánto se transfiere'; end if;
  if round(p_monto, 2) <> p_monto then raise exception 'El monto lleva como mucho 2 decimales'; end if;
  if cartera_texto(p_motivo, 300) is null then raise exception 'Escribe el motivo de la transferencia'; end if;
  if p_monto > cartera_saldo(o.id) then
    raise exception 'La cuenta "%" solo tiene %', o.nombre, to_char(cartera_saldo(o.id), 'FM999,999,990.00');
  end if;
  insert into cartera_operaciones (numero, tipo, estado, fecha, monto, descripcion, responsable, clave, creado_por, creado_por_texto)
  values (cartera_nuevo_numero(), 'transferencia', 'confirmada', f, p_monto, cartera_texto(p_motivo, 300),
          cartera_nombre_usuario(), nullif(trim(coalesce(p_clave, '')), ''), auth.uid(), cartera_nombre_usuario())
  returning * into op;
  insert into cartera_movimientos (operacion_id, cuenta_id, monto) values (op.id, o.id, -p_monto), (op.id, p_destino, p_monto);
  return op;
end $$;

-- ---------- Devoluciones a clientas ----------
create or replace function cartera_devolucion(p_monto numeric, p_fecha date, p_motivo text, p_pedido uuid default null,
                                              p_cuenta uuid default null, p_referencia text default null, p_clave text default null)
returns cartera_operaciones language plpgsql security definer set search_path = public as $$
declare
  op   cartera_operaciones;
  cfg  cartera_config;
  c    cartera_cuentas;
  f    date;
  disp numeric;
begin
  perform cartera_exigir('cartera_operar');
  op := cartera_ya_hecha(p_clave);
  if op.id is not null then return op; end if;
  perform cartera_turno();
  select * into cfg from cartera_config;
  f := cartera_fecha_valida(p_fecha);
  if p_monto is null or p_monto <= 0 then raise exception 'Escribe cuánto se devolvió'; end if;
  if round(p_monto, 2) <> p_monto then raise exception 'El monto lleva como mucho 2 decimales'; end if;
  if cartera_texto(p_motivo, 300) is null then raise exception 'Escribe el motivo de la devolución'; end if;
  if p_cuenta is not null and cfg.devoluciones <> 'elegir' then
    raise exception 'Según los ajustes, las devoluciones salen de lo no repartido';
  end if;
  if p_cuenta is not null then
    c := cartera_cuenta_viva(p_cuenta);
    disp := cartera_saldo(c.id);
  else
    disp := cartera_sin_repartir();
  end if;
  if p_monto > disp then
    raise exception '% solo tiene %', coalesce('La cuenta "' || c.nombre || '"', 'Lo no repartido'), to_char(disp, 'FM999,999,990.00');
  end if;
  if p_pedido is not null and p_monto > coalesce((select sum(monto) from pagos_reportados where order_id = p_pedido and estado = 'confirmado'), 0)
       - coalesce((select sum(monto) from cartera_operaciones where order_id = p_pedido and tipo = 'devolucion' and estado = 'confirmada'), 0) then
    raise exception 'Se devolvería más de lo que esa clienta pagó por ese pedido';
  end if;
  insert into cartera_operaciones (numero, tipo, estado, fecha, monto, descripcion, referencia, order_id, responsable, clave, creado_por, creado_por_texto)
  values (cartera_nuevo_numero(), 'devolucion', 'confirmada', f, p_monto, cartera_texto(p_motivo, 300), cartera_texto(p_referencia, 80),
          p_pedido, cartera_nombre_usuario(), nullif(trim(coalesce(p_clave, '')), ''), auth.uid(), cartera_nombre_usuario())
  returning * into op;
  insert into cartera_movimientos (operacion_id, cuenta_id, monto) values (op.id, p_cuenta, -p_monto);
  return op;
end $$;

-- ---------- Reverso (la única forma de corregir) ----------
create or replace function cartera_revertir(p_id uuid, p_motivo text)
returns cartera_operaciones language plpgsql security definer set search_path = public as $$
declare
  op   cartera_operaciones;
  rv   cartera_operaciones;
  mala text;
begin
  if not tiene_permiso('cartera_admin') then raise exception 'Solo el administrador de la cartera revierte operaciones'; end if;
  perform cartera_turno();
  select * into op from cartera_operaciones where id = p_id for update;
  if op.id is null then raise exception 'Operación no encontrada'; end if;
  if op.tipo = 'reverso' then raise exception 'Un reverso no se revierte'; end if;
  if op.estado <> 'confirmada' then raise exception 'Solo se revierte una operación confirmada (esta está %)', op.estado; end if;
  if cartera_texto(p_motivo, 300) is null then raise exception 'Escribe por qué se revierte'; end if;
  -- Revertir no puede dejar una cuenta (ni lo no repartido) en negativo.
  select string_agg(coalesce(c.nombre, 'Sin repartir'), ', ') into mala
    from (select cuenta_id, sum(monto) m from cartera_movimientos where operacion_id = op.id group by cuenta_id) x
    left join cartera_cuentas c on c.id = x.cuenta_id
   where x.m > 0 and (case when x.cuenta_id is null then cartera_sin_repartir() else cartera_saldo(x.cuenta_id) end) < x.m;
  if mala is not null then
    raise exception 'No alcanza para revertir: % ya usó ese dinero. Primero devuélvelo con una transferencia.', mala;
  end if;
  insert into cartera_operaciones (numero, tipo, estado, fecha, monto, descripcion, revierte, motivo, responsable, creado_por, creado_por_texto)
  values (cartera_nuevo_numero(), 'reverso', 'confirmada', cartera_hoy(), op.monto,
          'Reverso de ' || op.numero, op.id, cartera_texto(p_motivo, 300), cartera_nombre_usuario(), auth.uid(), cartera_nombre_usuario())
  returning * into rv;
  insert into cartera_movimientos (operacion_id, cuenta_id, monto)
  select rv.id, cuenta_id, -monto from cartera_movimientos where operacion_id = op.id;
  update cartera_operaciones set estado = 'revertida', motivo = cartera_texto(p_motivo, 300),
         revertido_por = auth.uid(), revertido_por_texto = cartera_nombre_usuario(), revertido_en = now()
   where id = op.id;
  return rv;
end $$;

-- ---------- Lectura para la pantalla ----------
-- Todo lo de un período: ingresos, repartido, gastado, devuelto; saldos al día de hoy.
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
    select c.id, c.nombre, c.descripcion, c.activa, c.orden,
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

-- Operaciones con sus renglones (para el historial y el de cada cuenta).
create or replace function cartera_historial(p_desde date, p_hasta date, p_cuenta uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform cartera_exigir('cartera_ver');
  return coalesce((
    select jsonb_agg(x order by (x->>'fecha') desc, (x->>'creado_en') desc)
      from (
        select to_jsonb(o) || jsonb_build_object(
                 'pedido', (select order_number from orders where id = o.order_id),
                 'revertida_por', (select numero from cartera_operaciones r where r.revierte = o.id),
                 'revierte_numero', (select numero from cartera_operaciones r where r.id = o.revierte),
                 'lineas', coalesce((select jsonb_agg(jsonb_build_object('cuenta_id', m.cuenta_id,
                                       'cuenta', coalesce(c.nombre, 'Sin repartir'), 'monto', m.monto) order by m.monto desc)
                                       from cartera_movimientos m left join cartera_cuentas c on c.id = m.cuenta_id
                                      where m.operacion_id = o.id), '[]'::jsonb),
                 'renglones', coalesce((select jsonb_agg(jsonb_build_object('cuenta_id', l.cuenta_id, 'cuenta', c.nombre,
                                       'porcentaje', l.porcentaje, 'monto_fijo', l.monto_fijo, 'monto', l.monto) order by c.orden, c.nombre)
                                       from cartera_reparto_lineas l join cartera_cuentas c on c.id = l.cuenta_id
                                      where l.operacion_id = o.id), '[]'::jsonb)) as x
          from cartera_operaciones o
         where (o.fecha between p_desde and p_hasta or o.estado in ('borrador', 'pendiente'))
           and (p_cuenta is null
                or exists (select 1 from cartera_movimientos m where m.operacion_id = o.id and m.cuenta_id = p_cuenta)
                or exists (select 1 from cartera_reparto_lineas l where l.operacion_id = o.id and l.cuenta_id = p_cuenta))
      ) t
  ), '[]'::jsonb);
end $$;

-- Cobros que forman el ingreso del período (para ver de dónde sale).
create or replace function cartera_cobros(p_desde date, p_hasta date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform cartera_exigir('cartera_ver');
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'fecha', (coalesce(r.confirmado_en, r.creado_en) at time zone 'America/Santo_Domingo')::date,
             'pedido', o.order_number, 'cliente', cl.full_name, 'monto', r.monto, 'metodo', r.metodo,
             'cancelado', o.status = 'cancelado')
           order by coalesce(r.confirmado_en, r.creado_en))
      from pagos_reportados r join orders o on o.id = r.order_id join clients cl on cl.id = o.client_id cross join cartera_config c
     where r.estado = 'confirmado'
       and (coalesce(r.confirmado_en, r.creado_en) at time zone 'America/Santo_Domingo')::date between greatest(p_desde, c.inicio) and p_hasta
  ), '[]'::jsonb);
end $$;

-- Mes por mes desde el inicio: ingresos, repartido, gastado por cuenta.
create or replace function cartera_por_mes()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  ini date;
begin
  perform cartera_exigir('cartera_ver');
  select date_trunc('month', inicio)::date into ini from cartera_config;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'mes', m.mes,
             'ingresos', cartera_ingresos_entre(m.mes, (m.mes + interval '1 month - 1 day')::date),
             'repartido', coalesce((select -sum(mv.monto) from cartera_movimientos mv join cartera_operaciones o on o.id = mv.operacion_id
                                     where mv.cuenta_id is null and o.tipo in ('reparto', 'reverso')
                                       and (o.tipo = 'reparto' or exists (select 1 from cartera_operaciones g where g.id = o.revierte and g.tipo = 'reparto'))
                                       and o.fecha >= m.mes and o.fecha < m.mes + interval '1 month'), 0),
             'gastado', coalesce((select -sum(mv.monto) from cartera_movimientos mv join cartera_operaciones o on o.id = mv.operacion_id
                                   where mv.cuenta_id is not null and (o.tipo = 'gasto'
                                         or (o.tipo = 'reverso' and exists (select 1 from cartera_operaciones g where g.id = o.revierte and g.tipo = 'gasto')))
                                     and o.fecha >= m.mes and o.fecha < m.mes + interval '1 month'), 0),
             'por_cuenta', coalesce((select jsonb_object_agg(c.nombre, jsonb_build_object(
                     'recibido', coalesce((select sum(mv.monto) from cartera_movimientos mv join cartera_operaciones o on o.id = mv.operacion_id
                                            where mv.cuenta_id = c.id and o.tipo = 'reparto' and o.fecha >= m.mes and o.fecha < m.mes + interval '1 month'), 0),
                     'gastado', coalesce((select -sum(mv.monto) from cartera_movimientos mv join cartera_operaciones o on o.id = mv.operacion_id
                                           where mv.cuenta_id = c.id and o.tipo = 'gasto' and o.fecha >= m.mes and o.fecha < m.mes + interval '1 month'), 0)))
                     from cartera_cuentas c), '{}'::jsonb)
           ) order by m.mes)
      from (select generate_series(ini, date_trunc('month', cartera_hoy())::date, interval '1 month')::date as mes) m
  ), '[]'::jsonb);
end $$;

-- ---------- Quién ejecuta qué ----------
do $$
declare f text;
begin
  foreach f in array array[
    'cartera_guardar_config(date, numeric, text)',
    'cartera_guardar_cuenta(uuid, text, text, boolean)',
    'cartera_borrar_cuenta(uuid)',
    'cartera_guardar_regla(date, jsonb, text)',
    'cartera_preparar_reparto(numeric, date, text, boolean)',
    'cartera_cambiar_linea(uuid, uuid, numeric)',
    'cartera_descartar_reparto(uuid)',
    'cartera_confirmar_reparto(uuid)',
    'cartera_gasto(uuid, numeric, date, text, text, text, text, text)',
    'cartera_decidir_gasto(uuid, boolean, text)',
    'cartera_transferir(uuid, uuid, numeric, date, text, text)',
    'cartera_devolucion(numeric, date, text, uuid, uuid, text, text)',
    'cartera_revertir(uuid, text)',
    'cartera_resumen(date, date)',
    'cartera_historial(date, date, uuid)',
    'cartera_cobros(date, date)',
    'cartera_por_mes()'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  foreach f in array array[
    'cartera_nombre_usuario()', 'cartera_ingresos_entre(date, date)', 'cartera_saldo(uuid)', 'cartera_sin_repartir()',
    'cartera_turno()', 'cartera_exigir(text)', 'cartera_nuevo_numero()', 'cartera_fecha_valida(date)',
    'cartera_cuenta_viva(uuid)', 'cartera_ya_hecha(text)', 'cartera_regla_vigente(date)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end $$;

-- ---------- Comprobantes (depósito privado) ----------
do $$
begin
  if not exists (select 1 from pg_namespace where nspname = 'storage') then
    raise notice 'Sin guardado de archivos (copia de pruebas): nada que hacer.';
    return;
  end if;
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('comprobantes', 'comprobantes', false, 5000000, array['image/jpeg','image/png','image/webp','application/pdf'])
  on conflict (id) do update
    set public = false, file_size_limit = 5000000,
        allowed_mime_types = array['image/jpeg','image/png','image/webp','application/pdf'];
  drop policy if exists comprobantes_ver on storage.objects;
  drop policy if exists comprobantes_subir on storage.objects;
  create policy comprobantes_ver on storage.objects for select to authenticated
    using (bucket_id = 'comprobantes' and (public.tiene_permiso('cartera_ver') or public.tiene_permiso('cartera_admin')));
  create policy comprobantes_subir on storage.objects for insert to authenticated
    with check (bucket_id = 'comprobantes' and (public.tiene_permiso('cartera_operar') or public.tiene_permiso('cartera_admin')));
  -- Nadie los cambia ni los borra: son prueba de un gasto.
end $$;

-- ---------- Las cuentas que pidió el dueño (5-dic-2026) ----------
-- Se cambian, se desactivan y se borran (mientras no tengan movimientos) desde la pantalla.
-- Sin regla de reparto: los porcentajes los pone el dueño en "Cuentas y reglas".
insert into cartera_cuentas (nombre, descripcion, orden)
select x.n, x.d, x.o from (values
  ('Capital',        'El dinero del negocio para reponer mercancía y seguir trabajando.', 10),
  ('Gastos fijos',   'Lo que se paga todos los meses: local, luz, internet, sueldos.',    20),
  ('Fondo de paz',   'Dinero apartado para estar tranquilos ante cualquier imprevisto.',   30),
  ('Lo tuyo',        'La parte del dueño.',                                               40)
) as x(n, d, o)
where not exists (select 1 from cartera_cuentas);

-- Regla que decidió el dueño (5-dic-2026): 10 % a cada una de las 4 cuentas.
-- El 60 % restante se queda sin repartir hasta que él decida.
insert into cartera_reglas (vigente_desde, nota)
select date '2026-12-01', '10 % a cada cuenta (decidido por el dueño el 5-dic-2026)'
 where not exists (select 1 from cartera_reglas);
insert into cartera_regla_lineas (regla_id, cuenta_id, porcentaje)
select r.id, c.id, 10
  from cartera_reglas r
  join cartera_cuentas c on c.nombre in ('Capital', 'Gastos fijos', 'Fondo de paz', 'Lo tuyo')
 where r.vigente_desde = date '2026-12-01'
   and not exists (select 1 from cartera_regla_lineas where regla_id = r.id);
