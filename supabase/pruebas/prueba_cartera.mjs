// CARTERA FINANCIERA: ingresos reales, repartos, gastos, transferencias,
// devoluciones, reversos, reglas por mes y permisos.
import { nuevaBase, como } from './base.mjs'
const db = await nuevaBase()
const q = (s, p) => db.query(s, p)
let ok = 0, mal = 0
const bien = (c, m) => { c ? (ok++, console.log('  OK   ', m)) : (mal++, console.log('  FALLA', m)) }
const falla = async (fn, m, txt) => {
  try { await fn(); bien(false, m + ' (debió ser rechazado)') } catch (e) {
    bien(!txt || e.message.includes(txt), m + (txt && !e.message.includes(txt) ? ` (mensaje: ${e.message})` : ''))
  }
}
const nu = async (e) => (await q(`insert into auth.users(email) values($1) returning id`, [e])).rows[0].id
const N = (x) => Number(x)
const uno = async (uid, sql, p) => (await como(db, uid, sql, p)).rows[0]
const val = async (uid, sql, p) => Object.values(await uno(uid, sql, p))[0]

// ---------- Personas ----------
const SUP = await nu('s@x'), ADM = await nu('a@x'), OPE = await nu('o@x'), VER = await nu('v@x'), NADA = await nu('n@x'), ANA = await nu('ana@x')
await q(`insert into profiles(id,tipo,es_supremo,usuario,telefono,full_name) values($1,'personal',true,'sup','1','Dueño')`, [SUP])
for (const [u, n] of [[ADM, 'Admin'], [OPE, 'Manuel'], [VER, 'Leticia'], [NADA, 'Sin permisos']])
  await q(`insert into profiles(id,tipo,usuario,telefono,full_name) values($1,'personal',lower($2),$3,$2)`, [u, n, n + '9'])
await q(`insert into pedidos_usuario_permisos values($1,'cartera_admin',true),($2,'cartera_operar',true),($2,'cartera_ver',true),($3,'cartera_ver',true)`, [ADM, OPE, VER])
await q(`insert into profiles(id,tipo,full_name) values($1,'clienta','Ana')`, [ANA])
await q(`insert into clients(profile_id,full_name,telefono_login,cedula) values($1,'Ana','8091110000','00100000001')`, [ANA])
const P = (await q(`insert into products(nombre,precio,stock) values('Shampoo',1000,100000) returning id`)).rows[0].id
const parada = (await q(`select id from delivery_stops limit 1`)).rows[0].id
const pedir = async (cant) => (await como(db, ANA, `select * from crear_pedido($1::jsonb,'parada',$2,null,'contado',0,'')`,
  [JSON.stringify([{ product_id: P, cantidad: cant }]), parada])).rows[0]
// Un cobro confirmado en una fecha (hora de RD, mediodía).
const cobro = async (orden, monto, fecha) => q(`insert into pagos_reportados(order_id,monto,metodo,estado,confirmado_en)
  values($1,$2,'transferencia','confirmado',($3::date + time '12:00') at time zone 'America/Santo_Domingo')`, [orden, monto, fecha])

const HOY = (await q(`select cartera_hoy() h`)).rows[0].h.toISOString().slice(0, 10)
const MES = HOY.slice(0, 8) + '01'
const res = (uid = SUP, d = MES, h = HOY) => val(uid, `select cartera_resumen($1,$2)`, [d, h])
const cta = async (nombre) => (await q(`select id from cartera_cuentas where nombre=$1`, [nombre])).rows[0].id
const saldo = async (nombre) => N((await q(`select cartera_saldo($1) s`, [await cta(nombre)])).rows[0].s)
const sinRep = async () => N((await q(`select cartera_sin_repartir() s`)).rows[0].s)
const total = async () => { const r = await res(); return N(r.disponible) }

console.log('0) Arranque: las 4 cuentas del dueño, 10 % cada una')
const iniciales = (await q(`select nombre from cartera_cuentas where impuesto is null order by orden`)).rows.map((r) => r.nombre)
bien(iniciales.join('|') === 'Capital|Gastos fijos|Fondo de paz|Lo tuyo', `Capital, Gastos fijos, Fondo de paz y Lo tuyo (${iniciales.join(', ')})`)
const r10 = (await q(`select c.nombre, l.porcentaje from cartera_regla_lineas l join cartera_cuentas c on c.id = l.cuenta_id`)).rows
bien(r10.length === 4 && r10.every((x) => Number(x.porcentaje) === 10), 'regla del dueño: 10 % a cada una (40 %); el 60 % queda sin repartir')
// Para las pruebas se desactivan esas 4 y se arman las cuentas del ejemplo del pedido.
for (const n of iniciales) await como(db, SUP, `select cartera_borrar_cuenta(id) from cartera_cuentas where nombre=$1`, [n])
// Las cuentas de impuestos se apagan aquí y se prueban en la sección 18.
const IMPUESTOS = (await q(`select id, nombre, descripcion from cartera_cuentas where impuesto is not null`)).rows
for (const c of IMPUESTOS) await como(db, SUP, `select cartera_guardar_cuenta($1,$2,$3,false)`, [c.id, c.nombre, c.descripcion])
const EJ = [['Compra de mercancía', 35], ['Gastos operativos', 15], ['Pago de empleados', 10], ['Publicidad y marketing', 5], ['Transporte y combustible', 0],
  ['Pago de deudas', 10], ['Ahorros del negocio', 10], ['Fondo de emergencia', 5], ['Ganancias', 10]]
for (const [n] of EJ) await como(db, SUP, `select cartera_guardar_cuenta(null,$1,'Cuenta de prueba')`, [n])
const cuentas = EJ.map(([n]) => n)
await como(db, SUP, `select cartera_guardar_config($1, 0, 'sin_repartir')`, [MES])
await como(db, SUP, `select cartera_guardar_regla($1,$2::jsonb,'Ejemplo del pedido')`, [MES, JSON.stringify(await Promise.all(EJ.map(async ([n, pct]) => ({ cuenta_id: (await q(`select id from cartera_cuentas where nombre=$1`, [n])).rows[0].id, porcentaje: pct }))))])
bien(N((await q(`select sum(porcentaje) s from cartera_regla_lineas`)).rows[0].s) === 100, 'la regla del ejemplo suma 100 %')

console.log('\n1) Mes sin ingresos')
let r = await res()
bien(N(r.ingresos) === 0 && N(r.sin_repartir) === 0 && N(r.disponible) === 0, 'todo en cero')
await falla(async () => como(db, SUP, `select cartera_preparar_reparto(1000)`), 'no se reparte lo que no ha entrado', 'Solo hay')

console.log('\n2) Ingresos de RD$100,000 en partes y en días distintos')
const o1 = await pedir(60), o2 = await pedir(40)
await cobro(o1.id, 30000, MES)
await cobro(o1.id, 30000, HOY)
await cobro(o2.id, 40000, HOY)
r = await res()
bien(N(r.ingresos) === 100000, `ingresos del mes 100,000 (${r.ingresos})`)
bien(N((await res(SUP, HOY, HOY)).ingresos) === (MES === HOY ? 100000 : 70000), 'ingresos de un solo día cuentan solo ese día')
bien(N(r.sin_repartir) === 100000, 'todo está sin repartir')
// Un cobro reportado pero no confirmado no es ingreso.
await q(`insert into pagos_reportados(order_id,monto,metodo,estado) values($1,5000,'transferencia','reportado')`, [o2.id])
bien(N((await res()).ingresos) === 100000, 'un pago sin confirmar no cuenta')
// Un cobro de antes del inicio no cuenta.
await q(`insert into pagos_reportados(order_id,monto,metodo,estado,confirmado_en) values($1,999,'efectivo','confirmado', now() - interval '400 days')`, [o2.id])
bien(N((await res(SUP, '2000-01-01', HOY)).ingresos) === 100000, 'lo cobrado antes del inicio de la cartera no cuenta')

console.log('\n3) Reparto automático del 100 %')
const rep1 = await val(ADM, `select cartera_preparar_reparto(100000)`)
const lineas = async (id) => Object.fromEntries((await q(`select c.nombre, l.monto from cartera_reparto_lineas l join cartera_cuentas c on c.id=l.cuenta_id where operacion_id=$1`, [id])).rows.map((x) => [x.nombre, N(x.monto)]))
let L = await lineas(rep1)
bien(L['Compra de mercancía'] === 35000 && L['Gastos operativos'] === 15000 && L['Ganancias'] === 10000 && L['Fondo de emergencia'] === 5000, 'mercancía 35,000 · operativos 15,000 · emergencia 5,000 · ganancias 10,000')
bien(Object.values(L).reduce((a, b) => a + b, 0) === 100000, 'el borrador suma 100,000')
bien(await sinRep() === 100000, 'preparar no mueve dinero (sigue sin repartir)')
await falla(async () => como(db, OPE, `select cartera_confirmar_reparto($1)`, [rep1]), 'quien solo opera no confirma repartos', 'administrador')
await como(db, ADM, `select cartera_confirmar_reparto($1)`, [rep1])
bien(await sinRep() === 0 && await saldo('Compra de mercancía') === 35000 && await saldo('Publicidad y marketing') === 5000, 'confirmado: cada cuenta tiene lo suyo, nada sin repartir')
r = await res()
bien(N(r.ingresos) === 100000 && N(r.repartido) === 100000, 'repartir NO es un ingreso nuevo (ingresos siguen en 100,000)')
bien(N(r.disponible) === 100000, 'dinero disponible total: 100,000')
await falla(async () => como(db, ADM, `select cartera_confirmar_reparto($1)`, [rep1]), 'el mismo reparto no se confirma dos veces', 'ya fue')
await falla(async () => q(`update cartera_movimientos set monto = 1 where operacion_id=$1`, [rep1]), 'un movimiento confirmado no se cambia (ni con acceso total)', 'no se cambian')
await falla(async () => q(`delete from cartera_operaciones where id=$1`, [rep1]), 'una operación confirmada no se borra', 'no se borra')
await falla(async () => q(`update cartera_reparto_lineas set monto = 1 where operacion_id=$1`, [rep1]), 'un reparto confirmado no se cambia', 'no se cambia')

console.log('\n4) Más de lo disponible')
await falla(async () => como(db, ADM, `select cartera_preparar_reparto(1)`), 'no se reparte si no queda nada sin repartir', 'Solo hay')
const o3 = await pedir(10)
await cobro(o3.id, 10000, HOY)
bien(await sinRep() === 10000, 'entró un cobro de 10,000: queda sin repartir')
await falla(async () => como(db, ADM, `select cartera_preparar_reparto(10000.01)`), 'no deja repartir un centavo de más', 'Solo hay')

console.log('\n5) Reparto manual, cambiado antes de confirmar y dejando dinero sin repartir')
const rep2 = await val(ADM, `select cartera_preparar_reparto(10000, null, 'a mano', false)`)
L = await lineas(rep2)
bien(Object.keys(L).length === 0, 'a mano: empieza vacío, nada calculado')
await como(db, ADM, `select cartera_cambiar_linea($1,$2,0)`, [rep2, await cta('Ahorros del negocio')])
bien(Object.keys(await lineas(rep2)).length === 0, 'poner 0 a una cuenta que no estaba no deja rastro')
await como(db, ADM, `select cartera_cambiar_linea($1,$2,6000)`, [rep2, await cta('Compra de mercancía')])
await como(db, ADM, `select cartera_cambiar_linea($1,$2,2500)`, [rep2, await cta('Transporte y combustible')])
await como(db, ADM, `select cartera_cambiar_linea($1,$2,5000)`, [rep2, await cta('Compra de mercancía')])
await falla(async () => como(db, ADM, `select cartera_cambiar_linea($1,$2,-5)`, [rep2, await cta('Ganancias')]), 'no acepta montos negativos')
await como(db, ADM, `select cartera_cambiar_linea($1,$2,6000)`, [rep2, await cta('Ganancias')])
await falla(async () => como(db, ADM, `select cartera_confirmar_reparto($1)`, [rep2]), '13,500 de 10,000: no deja confirmar más de lo disponible', 'Solo hay')
await como(db, ADM, `select cartera_cambiar_linea($1,$2,0)`, [rep2, await cta('Ganancias')])
await como(db, ADM, `select cartera_confirmar_reparto($1)`, [rep2])
bien(await saldo('Compra de mercancía') === 40000 && await saldo('Transporte y combustible') === 2500, 'mercancía 40,000 · transporte 2,500')
bien(await sinRep() === 2500, 'quedaron 2,500 sin repartir, a propósito')

console.log('\n6) Gastos desde cada cuenta')
const gasto = (uid, c, m, d, ref = null, clave = null) => como(db, uid, `select * from cartera_gasto($1,$2,null,$3,'Manuel',$4,null,$5)`, [c, m, d, ref, clave])
await gasto(OPE, await cta('Publicidad y marketing'), 1500, 'Anuncio en Instagram', 'FAC-100')
bien(await saldo('Publicidad y marketing') === 3500, 'publicidad tenía 5,000, gastó 1,500: queda 3,500')
await falla(async () => gasto(OPE, await cta('Publicidad y marketing'), 3500.01, 'Más anuncios'), 'no gasta más de lo que tiene la cuenta', 'solo tiene')
await falla(async () => gasto(OPE, await cta('Publicidad y marketing'), 100, 'Repetido', 'fac-100'), 'el mismo comprobante no se registra dos veces', 'Ya hay un gasto')
const g1 = (await gasto(OPE, await cta('Compra de mercancía'), 12000, 'Compra a suplidor', null, 'toque-1')).rows[0]
const g1b = (await gasto(OPE, await cta('Compra de mercancía'), 12000, 'Compra a suplidor', null, 'toque-1')).rows[0]
bien(g1.id === g1b.id && await saldo('Compra de mercancía') === 28000, 'doble toque (misma clave): un solo gasto, mercancía queda en 28,000')
for (const c of cuentas) {
  const s = await saldo(c)
  if (s > 0 && c !== 'Compra de mercancía' && c !== 'Publicidad y marketing') await gasto(OPE, await cta(c), 100, 'Gasto de prueba ' + c)
}
const g = (await q(`select o.*, (select cuenta_id from cartera_movimientos where operacion_id=o.id) c from cartera_operaciones o where id=$1`, [g1.id])).rows[0]
bien(g.responsable === 'Manuel' && g.creado_por === OPE && g.creado_por_texto === 'Manuel' && g.numero.startsWith('CF-'), 'el gasto guarda responsable, quién lo registró y su número')
await falla(async () => gasto(OPE, await cta('Gastos operativos'), 100, ''), 'sin descripción no se registra', 'Escribe en qué')
await falla(async () => como(db, OPE, `select cartera_gasto($1,100,$2::date + 1,'Mañana')`, [await cta('Gastos operativos'), HOY]), 'no acepta fecha futura', 'futura')
r = await res()
bien(N(r.gastado) === 1500 + 12000 + 700, `gastado del mes: 14,200 (${r.gastado})`)
bien(N(r.disponible) === 110000 - 14200, 'disponible = ingresos − gastos (95,800)')

console.log('\n7) Transferencias entre cuentas')
const antes = await total()
await como(db, OPE, `select cartera_transferir($1,$2,2000,null,'Faltó para mercancía')`, [await cta('Gastos operativos'), await cta('Compra de mercancía')])
bien(await saldo('Gastos operativos') === 15000 - 100 - 2000 && await saldo('Compra de mercancía') === 30000, 'operativos −2,000 · mercancía +2,000')
bien(await total() === antes, 'el total general no cambia')
bien(N((await res()).ingresos) === 110000, 'transferir no es ingreso')
await falla(async () => como(db, OPE, `select cartera_transferir($1,$1,10,null,'x')`, [await cta('Ganancias')]), 'no transfiere a la misma cuenta', 'misma')
await falla(async () => como(db, OPE, `select cartera_transferir($1,$2,999999,null,'x')`, [await cta('Ganancias'), await cta('Ahorros del negocio')]), 'no transfiere más de lo que hay', 'solo tiene')
await falla(async () => como(db, OPE, `select cartera_transferir($1,null,10,null,'x')`, [await cta('Ganancias')]), 'quien solo opera no devuelve a "sin repartir"', 'administrador')
await como(db, ADM, `select cartera_transferir($1,null,900,null,'Redistribuir')`, [await cta('Ganancias')])
bien(await sinRep() === 3400 && await saldo('Ganancias') === 9000, 'el administrador devuelve 900 a sin repartir para redistribuir')

console.log('\n8) Aprobación de gastos grandes')
await como(db, SUP, `select cartera_guardar_config($1, 5000, 'sin_repartir')`, [MES])
const pg = (await gasto(OPE, await cta('Compra de mercancía'), 8000, 'Compra grande')).rows[0]
bien(pg.estado === 'pendiente' && await saldo('Compra de mercancía') === 30000, 'gasto de 8,000 (> 5,000) queda esperando y no baja el saldo')
bien(N((await res()).pendientes) === 1, 'el resumen avisa 1 por aprobar')
await falla(async () => como(db, OPE, `select cartera_decidir_gasto($1,true)`, [pg.id]), 'quien lo hizo no se lo aprueba', 'administrador')
await como(db, ADM, `select cartera_decidir_gasto($1,true)`, [pg.id])
bien(await saldo('Compra de mercancía') === 22000, 'aprobado: mercancía baja a 22,000')
const pg2 = (await gasto(OPE, await cta('Compra de mercancía'), 6000, 'Otra compra grande')).rows[0]
await falla(async () => como(db, ADM, `select cartera_decidir_gasto($1,false,'')`, [pg2.id]), 'rechazar pide el motivo', 'por qué')
await como(db, ADM, `select cartera_decidir_gasto($1,false,'No estaba planeado')`, [pg2.id])
bien(await saldo('Compra de mercancía') === 22000, 'rechazado: el saldo no se toca')
const pg3 = (await gasto(ADM, await cta('Compra de mercancía'), 6000, 'El administrador no espera')).rows[0]
bien(pg3.estado === 'confirmada', 'el administrador no necesita aprobación')
await como(db, SUP, `select cartera_guardar_config($1, 0, 'sin_repartir')`, [MES])

console.log('\n9) Reversos (la única forma de corregir)')
const gr = (await gasto(OPE, await cta('Ahorros del negocio'), 1000, 'Se registró por error')).rows[0]
await falla(async () => como(db, OPE, `select cartera_revertir($1,'x')`, [gr.id]), 'quien solo opera no revierte', 'administrador')
await falla(async () => como(db, ADM, `select cartera_revertir($1,'')`, [gr.id]), 'revertir pide el motivo', 'por qué')
const rv = (await como(db, ADM, `select * from cartera_revertir($1,'Error de digitación')`, [gr.id])).rows[0]
bien(await saldo('Ahorros del negocio') === 10000 - 100, 'el reverso devuelve los 1,000 a ahorros')
const est = (await q(`select estado, revertido_por from cartera_operaciones where id=$1`, [gr.id])).rows[0]
bien(est.estado === 'revertida' && est.revertido_por === ADM && rv.revierte === gr.id, 'el gasto queda marcado como revertido, con quién y por cuál')
await falla(async () => como(db, ADM, `select cartera_revertir($1,'otra vez')`, [gr.id]), 'no se revierte dos veces')
await falla(async () => como(db, ADM, `select cartera_revertir($1,'x')`, [rv.id]), 'un reverso no se revierte', 'no se revierte')
await falla(async () => como(db, ADM, `select cartera_revertir($1,'x')`, [rep1]), 'no revierte un reparto cuyo dinero ya se gastó', 'No alcanza')
r = await res()
bien(N(r.gastado) === 14200 + 8000 + 6000, 'gastado no cuenta lo revertido')

console.log('\n10) Devoluciones y cancelaciones')
const o4 = await pedir(3)
await cobro(o4.id, 3000, HOY)
await q(`update orders set status='cancelado' where id=$1`, [o4.id])
bien(N((await res()).ingresos) === 113000, 'lo cobrado de un pedido cancelado sigue siendo ingreso hasta que se devuelve')
await falla(async () => como(db, OPE, `select cartera_devolucion(3500,null,'Le devolvimos',$1)`, [o4.id]), 'no se devuelve más de lo que pagó ese pedido', 'más de lo que')
await como(db, OPE, `select cartera_devolucion(3000,null,'Le devolvimos',$1,null,'TR-55')`, [o4.id])
r = await res()
bien(await sinRep() === 3400 && N(r.devuelto) === 3000, 'la devolución salió de lo no repartido (6,400 → 3,400) y se reporta como devuelta')
await falla(async () => como(db, OPE, `select cartera_devolucion(10,null,'x',null,$1)`, [await cta('Ganancias')]), 'según los ajustes no se elige cuenta', 'no repartido')
await como(db, SUP, `select cartera_guardar_config($1, 0, 'elegir')`, [MES])
await como(db, OPE, `select cartera_devolucion(500,null,'Producto dañado',null,$1)`, [await cta('Ganancias')])
bien(await saldo('Ganancias') === 8500, 'con "elegir", la devolución sale de la cuenta que se diga')
const o5 = await pedir(5)
await cobro(o5.id, 5000, HOY)
await q(`update orders set status='cancelado' where id=$1`, [o5.id])
await como(db, OPE, `select cartera_devolucion(2000,null,'Devolución parcial',$1,$2)`, [o5.id, await cta('Ganancias')])
await falla(async () => como(db, OPE, `select cartera_devolucion(3000.01,null,'Lo demás',$1,$2)`, [o5.id, await cta('Ganancias')]), 'devolución parcial: no deja devolver más de lo que queda de ese pedido', 'más de lo que')
bien(await saldo('Ganancias') === 6500 && await sinRep() === 8400, 'devolución parcial de 2,000 desde ganancias; el cobro de 5,000 entró a sin repartir')
await como(db, SUP, `select cartera_guardar_config($1, 0, 'sin_repartir')`, [MES])
await falla(async () => como(db, SUP, `select cartera_guardar_config('2020-01-01', 0, 'sin_repartir')`), 'la fecha de inicio ya no cambia con operaciones hechas', 'ya no se cambia')

console.log('\n11) Cambio de porcentajes para el mes siguiente')
const sig = (await q(`select (date_trunc('month', cartera_hoy()) + interval '1 month')::date d`)).rows[0].d.toISOString().slice(0, 10)
const lin = async (pares) => JSON.stringify(await Promise.all(pares.map(async ([n, p, f = 0]) => ({ cuenta_id: await cta(n), porcentaje: p, monto_fijo: f }))))
await falla(async () => como(db, ADM, `select cartera_guardar_regla($1,$2::jsonb)`, [sig, await lin([['Compra de mercancía', 70], ['Ganancias', 40]])]), 'porcentajes que pasan de 100 se rechazan', 'pasar de 100')
await falla(async () => como(db, ADM, `select cartera_guardar_regla('2020-01-01',$1::jsonb)`, [await lin([['Ganancias', 10]])]), 'una regla no empieza en un mes pasado', 'mes pasado')
await falla(async () => como(db, OPE, `select cartera_guardar_regla($1,$2::jsonb)`, [sig, await lin([['Ganancias', 10]])]), 'quien no es administrador no cambia reglas', 'administrador')
const g90 = await val(ADM, `select cartera_guardar_regla($1,$2::jsonb,'Más mercancía')`, [sig, await lin([['Compra de mercancía', 50], ['Pago de empleados', 20, 3000], ['Ganancias', 20]])])
bien(N(g90.suma_porcentajes) === 90, 'la regla nueva suma 90 % y la función lo dice (la pantalla advierte)')
const vig = (d) => q(`select (cartera_regla_vigente($1)).vigente_desde v`, [d]).then((x) => x.rows[0].v.toISOString().slice(0, 10))
bien(await vig(HOY) === '2026-12-01' && await vig(sig) === sig, 'este mes vale la regla vieja; desde el mes que viene, la nueva')
L = await lineas(rep1)
bien(L['Compra de mercancía'] === 35000 && L['Gastos operativos'] === 15000, 'el reparto ya hecho no cambió')
bien(N((await q(`select porcentaje from cartera_reparto_lineas where operacion_id=$1 and cuenta_id=$2`, [rep1, await cta('Compra de mercancía')])).rows[0].porcentaje) === 35, 'y guarda el 35 % con que se hizo')
// Fijos primero y porcentajes sobre lo que queda (se prueba con la regla de este mes reemplazada).
await como(db, ADM, `select cartera_guardar_regla($1,$2::jsonb)`, [MES, await lin([['Pago de empleados', 0, 1000], ['Compra de mercancía', 50], ['Ganancias', 50]])])
const o6 = await pedir(1)
await cobro(o6.id, 1000, HOY)  // sin repartir: 3,400 + 1,000 = 4,400
const rep3 = await val(ADM, `select cartera_preparar_reparto(3001)`)
L = await lineas(rep3)
bien(L['Pago de empleados'] === 1000 && L['Compra de mercancía'] === 1000.5 && L['Ganancias'] === 1000.5, 'fijo 1,000 primero; el resto (2,001) mitad y mitad')
await como(db, ADM, `select cartera_descartar_reparto($1)`, [rep3])
bien((await q(`select count(*) n from cartera_operaciones where id=$1`, [rep3])).rows[0].n == 0, 'un borrador se puede descartar')
L = await lineas(rep1)
bien(L['Compra de mercancía'] === 35000, 'reemplazar la regla del mes no tocó el reparto confirmado')

console.log('\n12) Cuentas: crear, cambiar, desactivar, borrar')
const nueva = await uno(ADM, `select * from cartera_guardar_cuenta(null,'Ferias','Stands en ferias de belleza')`)
await falla(async () => como(db, ADM, `select cartera_guardar_cuenta(null,' ferias ','otra')`), 'no repite nombres', 'Ya hay')
await falla(async () => como(db, ADM, `select cartera_guardar_cuenta(null,'Viajes','')`), 'pide para qué es', 'para qué')
await como(db, ADM, `select cartera_guardar_cuenta($1,'Ferias y eventos','Stands y eventos',true)`, [nueva.id])
bien((await q(`select nombre from cartera_cuentas where id=$1`, [nueva.id])).rows[0].nombre === 'Ferias y eventos', 'se cambia nombre y descripción')
await como(db, ADM, `select cartera_borrar_cuenta($1)`, [nueva.id])
bien((await q(`select count(*) n from cartera_cuentas where id=$1`, [nueva.id])).rows[0].n == 0, 'una cuenta sin movimientos se borra')
await falla(async () => como(db, ADM, `select cartera_borrar_cuenta($1)`, [await cta('Ganancias')]), 'una cuenta con movimientos no se borra', 'se desactiva')
const ah = await cta('Ahorros del negocio')
await como(db, ADM, `select cartera_guardar_cuenta($1,'Ahorros del negocio','Dinero guardado',false)`, [ah])
await falla(async () => gasto(OPE, ah, 10, 'x'), 'una cuenta desactivada no gasta', 'desactivada')
bien(await saldo('Ahorros del negocio') === 9900, 'desactivarla no le quita su saldo')
await como(db, ADM, `select cartera_guardar_cuenta($1,'Ahorros del negocio','Dinero guardado',true)`, [ah])

console.log('\n13) Permisos')
await falla(async () => como(db, NADA, `select cartera_resumen($1,$2)`, [MES, HOY]), 'sin permisos no ve la cartera', 'permiso')
bien((await como(db, NADA, `select count(*) n from cartera_cuentas`)).rows[0].n == 0, 'sin permisos no lee ni las tablas')
bien(N((await res(VER)).ingresos) === 119000, 'quien solo ve, ve el resumen')
await falla(async () => gasto(VER, await cta('Ganancias'), 10, 'x'), 'quien solo ve no registra gastos', 'permiso')
await falla(async () => como(db, VER, `select cartera_guardar_cuenta(null,'Nueva','Para algo')`), 'quien solo ve no crea cuentas', 'administrador')
await falla(async () => como(db, OPE, `select cartera_preparar_reparto(10)`), 'quien opera no reparte', 'administrador')
await falla(async () => como(db, OPE, `insert into cartera_movimientos(operacion_id,cuenta_id,monto) values($1,null,999999)`, [rep1]), 'nadie escribe directo en los movimientos')
await falla(async () => como(db, SUP, `update cartera_cuentas set nombre='x'`), 'ni el dueño escribe directo en las tablas (todo por las funciones)')
await falla(async () => como(db, null, `select cartera_resumen($1,$2)`, [MES, HOY]), 'alguien de afuera no entra')
await falla(async () => como(db, ANA, `select cartera_resumen($1,$2)`, [MES, HOY]), 'una clienta no ve la cartera')
bien((await como(db, ANA, `select count(*) n from cartera_operaciones`)).rows[0].n == 0, 'una clienta no lee los movimientos')

console.log('\n14) Auditoría')
const aud = (await q(`select tabla, accion, quien_texto from cartera_auditoria`)).rows
bien(aud.some((a) => a.tabla === 'cartera_cuentas' && a.accion === 'update' && a.quien_texto === 'Admin'), 'anota quién cambió una cuenta')
bien(aud.some((a) => a.tabla === 'cartera_cuentas' && a.accion === 'delete'), 'anota la cuenta borrada')
bien(aud.some((a) => a.tabla === 'cartera_config' && a.quien_texto === 'Dueño'), 'anota los cambios de ajustes')
bien(aud.some((a) => a.tabla === 'cartera_operaciones' && a.accion === 'update' && a.quien_texto === 'Admin'), 'anota confirmaciones y reversos')

console.log('\n15) Cuadre final: cada peso tiene dónde estar')
r = await res()
const enCuentas = (await q(`select coalesce(sum(monto),0) s from cartera_movimientos where cuenta_id is not null`)).rows[0].s
const devuelto = N((await q(`select coalesce(sum(monto),0) s from cartera_operaciones where tipo='devolucion' and estado='confirmada'`)).rows[0].s)
const gastado = N((await q(`select coalesce(sum(monto),0) s from cartera_operaciones where tipo='gasto' and estado='confirmada'`)).rows[0].s)
bien(N(r.ingresos_total) - gastado - devuelto === N(r.disponible), `ingresos ${r.ingresos_total} − gastos ${gastado} − devuelto ${devuelto} = disponible ${r.disponible}`)
bien(N(r.sin_repartir) + N(enCuentas) === N(r.disponible), 'sin repartir + saldos de cuentas = disponible')
bien(r.cuentas.every((c) => N(c.saldo) >= 0) && N(r.sin_repartir) >= 0, 'ninguna cuenta quedó en negativo')
const hist = await val(SUP, `select cartera_historial($1,$2,$3)`, [MES, HOY, await cta('Compra de mercancía')])
bien(hist.length >= 5 && hist.every((h) => h.lineas.some((l) => l.cuenta === 'Compra de mercancía') || h.renglones.some((l) => l.cuenta === 'Compra de mercancía')), `historial de una cuenta: ${hist.length} operaciones, todas suyas`)
const pm = await val(SUP, `select cartera_por_mes()`)
bien(pm.length >= 1 && N(pm[pm.length - 1].ingresos) === 119000, 'mes por mes: el mes trae sus ingresos')
const cb = await val(SUP, `select cartera_cobros($1,$2)`, [MES, HOY])
bien(cb.length === 7 && cb.filter((x) => x.cancelado).length === 2, 'lista de cobros del período (con sus cancelados marcados)')

console.log('\n16) Costo de los productos: solo lo ve el dueño')
await q(`insert into pedidos_usuario_permisos values($1,'productos',true)`, [OPE])
await falla(async () => como(db, OPE, `insert into producto_costos(product_id,costo) values($1,450)`, [P]), 'ni con permiso de Productos lo pone otro del personal')
await como(db, SUP, `insert into producto_costos(product_id,costo) values($1,450)`, [P])
await como(db, SUP, `update producto_costos set costo=480 where product_id=$1`, [P])
const pc = (await q(`select * from producto_costos where product_id=$1`, [P])).rows[0]
bien(Number(pc.costo) === 480 && pc.actualizado_por_texto === 'Dueño', 'el dueño pone el costo y queda anotado')
const hc = (await q(`select antes, despues from producto_costos_historial where product_id=$1 order by id`, [P])).rows
bien(hc.length === 2 && Number(hc[1].antes) === 450 && Number(hc[1].despues) === 480, 'cada cambio de costo queda en el historial')
bien((await como(db, OPE, `select count(*)::int n from producto_costos`)).rows[0].n === 0, 'Manuel (Productos y Cartera) NO ve el costo')
bien((await como(db, ADM, `select count(*)::int n from producto_costos`)).rows[0].n === 0, 'el administrador de la cartera tampoco lo ve')
bien((await como(db, OPE, `select count(*)::int n from producto_costos_historial`)).rows[0].n === 0, 'ni su historial')
bien((await como(db, ANA, `select count(*)::int n from producto_costos`)).rows[0].n === 0, 'una clienta NO ve el costo')
await falla(async () => como(db, null, `select count(*) from producto_costos`), 'alguien de afuera no lo lee')
bien((await como(db, OPE, `update producto_costos set costo=1 where product_id=$1 returning 1`, [P])).rows.length === 0, 'otro del personal no lo cambia')
await falla(async () => como(db, SUP, `update producto_costos set costo=-5 where product_id=$1`, [P]), 'no acepta costo negativo')

console.log('\n17) Impuestos del mes')
const imp = await val(SUP, `select cartera_impuestos($1)`, [MES])
const vend = N((await q(`select coalesce(sum(subtotal-descuento),0) s from orders where status <> 'cancelado' and created_at >= ($1::date::timestamp at time zone 'America/Santo_Domingo')`, [MES])).rows[0].s)
bien(N(imp.vendido) === vend && vend > 0, `vendido del mes sin cancelados (${imp.vendido})`)
bien(N(imp.itbis) === Math.round(vend * 18 / 118 * 100) / 100, `ITBIS = vendido × 18/118 (${imp.itbis})`)
bien(N(imp.anticipo) === 181 && N(imp.total_dgii) === N(imp.itbis) + 181, 'anticipo fijo de 181 y total DGII = ITBIS + anticipo')
const dow = (t) => new Date(t + 'T12:00:00').getDay()
bien(![0, 6].includes(dow(imp.itbis_vence)) && ![0, 6].includes(dow(imp.anticipo_vence)), `vencimientos en día hábil (${imp.itbis_vence}, ${imp.anticipo_vence})`)
bien((await q(`select cartera_dia_habil('2027-02-20') d`)).rows[0].d.toISOString().slice(0, 10) === '2027-02-22', 'el 20 de febrero 2027 (sábado) pasa al lunes 22')
await como(db, SUP, `select cartera_guardar_impuestos(181, 350)`)
bien(N((await val(SUP, `select cartera_impuestos($1)`, [MES])).residuos) === 350, 'residuos sólidos se guardan')
await falla(async () => como(db, OPE, `select cartera_guardar_impuestos(1, 1)`), 'otro del personal no cambia los montos', 'administrador')
await falla(async () => como(db, NADA, `select cartera_impuestos($1)`, [MES]), 'sin permiso no ve los impuestos', 'permiso')


console.log('\n18) Impuestos en cuentas aparte y el ITBIS de las compras')
bien(IMPUESTOS.length === 3, `hay 3 cuentas de impuestos (${IMPUESTOS.map((c) => c.nombre).join(', ')})`)
for (const c of IMPUESTOS) await como(db, SUP, `select cartera_guardar_cuenta($1,$2,$3,true)`, [c.id, c.nombre, c.descripcion])
const o18 = await pedir(10)
await cobro(o18.id, 11800 + 1180 - (await sinRep()) > 0 ? 11800 + 1180 - (await sinRep()) : 0.01, HOY)
const ri1 = await val(ADM, `select cartera_preparar_reparto(11800)`)
const LI = await lineas(ri1)
bien(LI['ITBIS por pagar'] === 1800, `ITBIS apartado primero: 11,800 × 18/118 = 1,800 (${LI['ITBIS por pagar']})`)
bien(LI['Anticipo'] === 181, `anticipo del mes: 181 (${LI['Anticipo']})`)
bien(LI['Residuos sólidos'] === 350, `residuos del mes: 350 (${LI['Residuos sólidos']})`)
const pctMerc = N((await q(`select l.porcentaje from cartera_regla_lineas l join cartera_cuentas c on c.id=l.cuenta_id where c.nombre='Compra de mercancía' and l.regla_id=(cartera_regla_vigente(cartera_hoy())).id`)).rows[0]?.porcentaje || 0)
const resto18 = 11800 - 1800 - 181 - 350
bien(Object.entries(LI).filter(([n]) => !['ITBIS por pagar', 'Anticipo', 'Residuos sólidos'].includes(n)).reduce((s, [, v]) => s + v, 0) <= resto18 + 0.001, `las demás cuentas se reparten de lo que queda después de impuestos (${resto18})`)
await como(db, ADM, `select cartera_confirmar_reparto($1)`, [ri1])
const ri2 = await val(ADM, `select cartera_preparar_reparto(1180)`)
const LI2 = await lineas(ri2)
bien(LI2['ITBIS por pagar'] === 180 && LI2['Anticipo'] === 0 && LI2['Residuos sólidos'] === 0, 'segundo reparto del mes: solo ITBIS; anticipo y residuos ya estaban apartados')
await como(db, ADM, `select cartera_confirmar_reparto($1)`, [ri2])
bien(await saldo('ITBIS por pagar') === 1980 && await saldo('Anticipo') === 181 && await saldo('Residuos sólidos') === 350, 'saldos: ITBIS 1,980 · anticipo 181 · residuos 350')

const antes18 = await val(SUP, `select cartera_impuestos($1)`, [MES])
bien(N(antes18.apartado.itbis.saldo) === 1980, 'la pestaña Impuestos muestra lo apartado en la cuenta ITBIS')
const merc = await cta('Compra de mercancía')
await falla(async () => como(db, OPE, `select cartera_gasto($1,100,null,'Mal',null,null,null,null,150)`, [merc]), 'el ITBIS no puede pasar del monto', 'mayor que el monto')
await falla(async () => como(db, OPE, `select cartera_gasto($1,100,null,'Mal',null,null,null,null,-1)`, [merc]), 'el ITBIS no puede ser negativo', 'no es válido')
const gi = (await como(db, OPE, `select * from cartera_gasto($1,1180,null,'Compra de cajas sin comprobante',null,null,null,null,180)`, [merc])).rows[0]
const imp18 = await val(SUP, `select cartera_impuestos($1)`, [MES])
bien(N(imp18.itbis_compras) === 180 && N(imp18.compras) === 1, 'la compra sin comprobante fiscal resta su ITBIS (180)')
bien(N(imp18.itbis) === Math.max(Math.round((N(imp18.itbis_ventas) - 180) * 100) / 100, 0), `ITBIS a pagar = ventas ${imp18.itbis_ventas} − compras 180 = ${imp18.itbis}`)
bien(N(imp18.total_dgii) === N(imp18.itbis) + N(imp18.anticipo), 'total DGII usa el ITBIS ya restado')
await falla(async () => q(`update cartera_operaciones set itbis = 1 where id=$1`, [gi.id]), 'el ITBIS de un gasto hecho no se cambia', 'no se puede cambiar')
await como(db, SUP, `select cartera_revertir($1,'Prueba')`, [gi.id])
bien(N((await val(SUP, `select cartera_impuestos($1)`, [MES])).itbis_compras) === 0, 'un gasto revertido ya no resta ITBIS')
await falla(async () => como(db, SUP, `select cartera_borrar_cuenta($1)`, [await cta('Anticipo')]), 'una cuenta de impuesto no se borra', 'no se borra')
bien((await res()).cuentas.find((c) => c.nombre === 'ITBIS por pagar').impuesto === 'itbis', 'el resumen marca qué cuenta es de impuesto')

console.log(`\n${ok} bien, ${mal} mal`)
process.exit(mal ? 1 : 0)
