import { useEffect, useState } from 'react'
import { Plus, Pencil, Trash2, Power, AlertTriangle, History } from 'lucide-react'
import { supabase } from '../../lib/supabaseClient'
import { formatMoney } from '../../utils/format'
import { hoyRD, mesesDesde, nombreMes, dia, hora, mensaje } from '../../utils/cartera'

// CARTERA → Cuentas y reglas (solo administrador de la cartera)
//   · cuentas: crear, cambiar nombre y para qué es, desactivar, borrar si nunca tuvo dinero
//   · regla de reparto por mes: % y monto fijo por cuenta, desde el día 1 de un mes
//   · ajustes: fecha de inicio, gastos que esperan aprobación, de dónde salen las devoluciones
//   · auditoría: quién cambió qué

export default function CarteraAjustes({ r, recargar }) {
  return (
    <div className="space-y-5">
      <Cuentas r={r} recargar={recargar} />
      <Reglas r={r} recargar={recargar} />
      <Ajustes r={r} recargar={recargar} />
      <Auditoria />
    </div>
  )
}

const caja = 'w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-oro focus:outline-none'
const Tarjeta = ({ titulo, extra, children }) => (
  <section className="rounded-2xl border border-gray-100 bg-white">
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 px-4 py-3">
      <h2 className="text-sm font-semibold text-tinta">{titulo}</h2>{extra}
    </div>
    <div className="p-4">{children}</div>
  </section>
)

// ---------- Cuentas ----------
function Cuentas({ r, recargar }) {
  const [editando, setEditando] = useState(null) // {id?, nombre, descripcion, activa}
  const [error, setError] = useState('')
  const [ocupado, setOcupado] = useState(false)

  async function guardar() {
    setError(''); setOcupado(true)
    const { error: e } = await supabase.rpc('cartera_guardar_cuenta', {
      p_id: editando.id || null, p_nombre: editando.nombre, p_descripcion: editando.descripcion, p_activa: editando.activa,
    })
    setOcupado(false)
    if (e) return setError(mensaje(e))
    setEditando(null); recargar()
  }
  async function activar(c) {
    if (c.activa && !window.confirm(`¿Desactivar «${c.nombre}»?\nConserva su saldo (${formatMoney(c.saldo)}), pero no recibirá repartos ni gastos hasta que la actives.`)) return
    const { error: e } = await supabase.rpc('cartera_guardar_cuenta', { p_id: c.id, p_nombre: c.nombre, p_descripcion: c.descripcion, p_activa: !c.activa })
    if (e) setError(mensaje(e)); else recargar()
  }
  async function borrar(c) {
    if (!window.confirm(`¿Borrar la cuenta «${c.nombre}»?`)) return
    const { error: e } = await supabase.rpc('cartera_borrar_cuenta', { p_id: c.id })
    if (e) setError(mensaje(e)); else recargar()
  }

  return (
    <Tarjeta titulo="Cuentas" extra={
      <button onClick={() => setEditando({ nombre: '', descripcion: '', activa: true })} className="flex items-center gap-1.5 rounded-full bg-negro px-3 py-1.5 text-xs font-semibold text-oro"><Plus size={14} /> Nueva cuenta</button>
    }>
      {error && <p className="mb-3 rounded-lg bg-red-50 p-2.5 text-sm text-red-700">{error}</p>}
      {editando && (
        <div className="mb-4 rounded-xl border border-oro/50 bg-crema p-3">
          <div className="grid gap-3 md:grid-cols-[1fr_2fr]">
            <input value={editando.nombre} onChange={(e) => setEditando({ ...editando, nombre: e.target.value })} maxLength={60} placeholder="Nombre de la cuenta" className={caja} />
            <input value={editando.descripcion} onChange={(e) => setEditando({ ...editando, descripcion: e.target.value })} maxLength={300} placeholder="¿Para qué se usa este dinero?" className={caja} />
          </div>
          <div className="mt-3 flex justify-end gap-2">
            <button onClick={() => { setEditando(null); setError('') }} className="rounded-full border border-gray-300 px-4 py-1.5 text-sm font-semibold text-gray-600">Cancelar</button>
            <button onClick={guardar} disabled={ocupado} className="rounded-full bg-negro px-4 py-1.5 text-sm font-semibold text-oro disabled:opacity-40">{editando.id ? 'Guardar cambios' : 'Crear cuenta'}</button>
          </div>
        </div>
      )}
      <ul className="divide-y divide-gray-100">
        {r.cuentas.map((c) => (
          <li key={c.id} className="flex items-center gap-3 py-2.5">
            <div className="min-w-0 flex-1">
              <p className={`text-sm font-semibold ${c.activa ? 'text-tinta' : 'text-gray-400'}`}>{c.nombre}{!c.activa && <span className="ml-2 text-[10px] uppercase">desactivada</span>}</p>
              <p className="truncate text-xs text-gray-500">{c.descripcion}</p>
            </div>
            <span className="text-sm tabular-nums text-gray-600">{formatMoney(c.saldo)}</span>
            <div className="flex gap-1">
              <button onClick={() => setEditando({ id: c.id, nombre: c.nombre, descripcion: c.descripcion, activa: c.activa })} title="Cambiar nombre o descripción" className="rounded-full p-1.5 text-gray-500 hover:bg-gray-100"><Pencil size={15} /></button>
              <button onClick={() => activar(c)} title={c.activa ? 'Desactivar' : 'Activar'} className={`rounded-full p-1.5 hover:bg-gray-100 ${c.activa ? 'text-green-700' : 'text-gray-400'}`}><Power size={15} /></button>
              <button onClick={() => borrar(c)} title="Borrar (solo si nunca tuvo dinero)" className="rounded-full p-1.5 text-red-600 hover:bg-red-50"><Trash2 size={15} /></button>
            </div>
          </li>
        ))}
      </ul>
    </Tarjeta>
  )
}

// ---------- Reglas ----------
function Reglas({ r, recargar }) {
  const HOY = hoyRD()
  const meses = mesesDesde(HOY)
  const [mes, setMes] = useState(meses[0])
  const [lineas, setLineas] = useState(null)
  const [existe, setExiste] = useState(false)
  const [nota, setNota] = useState('')
  const [error, setError] = useState('')
  const [hecho, setHecho] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const activas = r.cuentas.filter((c) => c.activa)

  // Carga la regla que valdrá en ese mes (la suya o la anterior vigente), como punto de partida.
  useEffect(() => {
    setLineas(null); setError(''); setHecho('')
    supabase.from('cartera_reglas').select('id, vigente_desde, nota, cartera_regla_lineas(cuenta_id, porcentaje, monto_fijo)')
      .lte('vigente_desde', mes).order('vigente_desde', { ascending: false }).limit(1)
      .then(({ data, error: e }) => {
        if (e) return setError(mensaje(e))
        const reg = data?.[0]
        setExiste(reg?.vigente_desde === mes)
        setNota(reg?.vigente_desde === mes ? reg.nota || '' : '')
        setLineas(activas.map((c) => {
          const l = reg?.cartera_regla_lineas.find((x) => x.cuenta_id === c.id)
          return { cuenta_id: c.id, nombre: c.nombre, porcentaje: String(Number(l?.porcentaje || 0)), monto_fijo: String(Number(l?.monto_fijo || 0)) }
        }))
      })
  }, [mes, r]) // eslint-disable-line react-hooks/exhaustive-deps

  const suma = (lineas || []).reduce((n, l) => n + (Number(l.porcentaje) || 0), 0)
  const fijos = (lineas || []).reduce((n, l) => n + (Number(l.monto_fijo) || 0), 0)
  const pon = (i, k) => (e) => setLineas(lineas.map((x, j) => (j === i ? { ...x, [k]: e.target.value } : x)))

  async function guardar() {
    setError(''); setHecho('')
    for (const l of lineas) {
      const p = Number(l.porcentaje), f = Number(l.monto_fijo)
      if (!Number.isFinite(p) || p < 0 || p > 100) return setError(`Porcentaje no válido en «${l.nombre}»`)
      if (!Number.isFinite(f) || f < 0) return setError(`Monto fijo no válido en «${l.nombre}»`)
    }
    if (suma > 100) return setError(`Los porcentajes suman ${suma} %: no pueden pasar de 100`)
    const aviso = Math.abs(suma - 100) > 0.001 ? `\n\nOjo: los porcentajes suman ${suma} %. Lo que falte para 100 % se quedará sin repartir.` : ''
    if (!window.confirm(`¿Guardar la regla que vale desde el 1 de ${nombreMes(mes)}?\nLos repartos ya hechos no cambian.${aviso}`)) return
    setOcupado(true)
    const { error: e } = await supabase.rpc('cartera_guardar_regla', {
      p_vigente_desde: mes, p_nota: nota,
      p_lineas: lineas.map((l) => ({ cuenta_id: l.cuenta_id, porcentaje: Number(l.porcentaje) || 0, monto_fijo: Number(l.monto_fijo) || 0 })),
    })
    setOcupado(false)
    if (e) return setError(mensaje(e))
    setHecho('Regla guardada.'); recargar()
  }

  return (
    <Tarjeta titulo="Regla de reparto" extra={
      <select value={mes} onChange={(e) => setMes(e.target.value)} className="rounded-full border border-gray-300 bg-white px-3 py-1.5 text-sm capitalize">
        {meses.map((m, i) => <option key={m} value={m}>Desde {nombreMes(m)}{i === 0 ? ' (este mes)' : ''}</option>)}
      </select>
    }>
      <p className="mb-3 text-xs text-gray-500">
        Al repartir, primero se apartan los <b>montos fijos</b>; los <b>porcentajes</b> se aplican a lo que queda.
        Cambiar la regla solo afecta los repartos que se hagan desde esa fecha. {r.regla && <>Vigente hoy: desde {dia(r.regla.vigente_desde)}.</>}
        {r.reglas_futuras?.length > 0 && <> Ya hay regla para: {r.reglas_futuras.map((x) => nombreMes(x.vigente_desde)).join(', ')}.</>}
      </p>
      {!existe && lineas && <p className="mb-3 text-xs font-semibold text-oroprof">Este mes aún no tiene regla propia: se muestra la anterior para que partas de ahí.</p>}
      {!lineas ? <p className="py-4 text-center text-sm text-gray-400">Cargando…</p> : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[28rem] text-sm">
              <thead className="text-left text-[11px] uppercase tracking-wide text-gray-500">
                <tr><th className="py-1.5">Cuenta</th><th className="w-28 py-1.5 text-right">Porcentaje</th><th className="w-36 py-1.5 text-right">Fijo al mes (RD$)</th></tr>
              </thead>
              <tbody>
                {lineas.map((l, i) => (
                  <tr key={l.cuenta_id} className="border-t border-gray-100">
                    <td className="py-1.5">{l.nombre}</td>
                    <td className="py-1.5 text-right"><span className="inline-flex items-center gap-1"><input inputMode="decimal" value={l.porcentaje} onChange={pon(i, 'porcentaje')} className="w-16 rounded-lg border border-gray-300 px-2 py-1 text-right tabular-nums" /> %</span></td>
                    <td className="py-1.5 text-right"><input inputMode="decimal" value={l.monto_fijo} onChange={pon(i, 'monto_fijo')} className="w-28 rounded-lg border border-gray-300 px-2 py-1 text-right tabular-nums" /></td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-gray-200 font-semibold">
                  <td className="py-2">Total</td>
                  <td className={`py-2 text-right tabular-nums ${suma > 100 ? 'text-red-700' : 'text-tinta'}`}>{suma} %</td>
                  <td className="py-2 text-right tabular-nums">{formatMoney(fijos)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          {suma > 100 && (
            <p className="mt-2 flex items-center gap-2 rounded-lg bg-amber-50 p-2.5 text-sm text-amber-900"><AlertTriangle size={15} className="shrink-0" /> Suman {suma} %: no pueden pasar de 100.</p>
          )}
          {suma < 100 && (
            <p className="mt-2 rounded-lg bg-cremaoscura/60 p-2.5 text-sm text-tinta">Las cuentas se llevan el {suma} %; el {Number((100 - suma).toFixed(2))} % restante se quedará sin repartir.</p>
          )}
          <input value={nota} onChange={(e) => setNota(e.target.value)} maxLength={300} placeholder="Nota (opcional): por qué se cambió" className={`${caja} mt-3`} />
          {error && <p className="mt-3 rounded-lg bg-red-50 p-2.5 text-sm text-red-700">{error}</p>}
          {hecho && <p className="mt-3 rounded-lg bg-green-50 p-2.5 text-sm text-green-800">{hecho}</p>}
          <div className="mt-3 flex justify-end">
            <button onClick={guardar} disabled={ocupado} className="rounded-full bg-negro px-5 py-2 text-sm font-semibold text-oro disabled:opacity-40">Guardar regla</button>
          </div>
        </>
      )}
    </Tarjeta>
  )
}

// ---------- Ajustes ----------
function Ajustes({ r, recargar }) {
  const cfg = r.config
  const [f, setF] = useState({ inicio: cfg.inicio, limite: String(Number(cfg.limite_aprobacion)), devoluciones: cfg.devoluciones })
  const [error, setError] = useState('')
  const [hecho, setHecho] = useState('')
  const hayOperaciones = r.hay_operaciones

  async function guardar() {
    setError(''); setHecho('')
    const lim = Number(f.limite)
    if (!Number.isFinite(lim) || lim < 0) return setError('El límite no es válido')
    if (!window.confirm('¿Guardar los ajustes de la cartera?')) return
    const { error: e } = await supabase.rpc('cartera_guardar_config', { p_inicio: f.inicio, p_limite: lim, p_devoluciones: f.devoluciones })
    if (e) return setError(mensaje(e))
    setHecho('Ajustes guardados.'); recargar()
  }

  return (
    <Tarjeta titulo="Ajustes y aprobaciones">
      <div className="grid gap-4 md:grid-cols-3">
        <label className="block text-sm">
          <span className="mb-1 block text-xs font-semibold text-gray-600">La cartera cuenta desde</span>
          <input type="date" max={hoyRD()} value={f.inicio} onChange={(e) => setF({ ...f, inicio: e.target.value })} disabled={hayOperaciones} className={`${caja} disabled:bg-gray-50`} />
          <span className="mt-1 block text-[11px] text-gray-400">{hayOperaciones ? 'Ya hay operaciones: esta fecha no se cambia.' : 'Lo cobrado antes de esta fecha no entra.'}</span>
        </label>
        <label className="block text-sm">
          <span className="mb-1 block text-xs font-semibold text-gray-600">Gastos que esperan aprobación</span>
          <input inputMode="decimal" value={f.limite} onChange={(e) => setF({ ...f, limite: e.target.value })} className={caja} />
          <span className="mt-1 block text-[11px] text-gray-400">Por encima de este monto, el gasto de quien no es administrador espera aprobación. 0 = nunca.</span>
        </label>
        <label className="block text-sm">
          <span className="mb-1 block text-xs font-semibold text-gray-600">Las devoluciones salen de</span>
          <select value={f.devoluciones} onChange={(e) => setF({ ...f, devoluciones: e.target.value })} className={caja}>
            <option value="sin_repartir">Lo sin repartir</option>
            <option value="elegir">La cuenta que se elija cada vez</option>
          </select>
          <span className="mt-1 block text-[11px] text-gray-400">Lo cobrado de un pedido cancelado sigue siendo ingreso hasta que se registra su devolución.</span>
        </label>
      </div>
      <p className="mt-3 text-xs text-gray-500">
        Los descuentos bajan el total del pedido antes de cobrar, así que ya vienen descontados del ingreso.
        Quién ve, quién registra y quién administra la cartera se da en <b>Roles y permisos</b> (Cartera: ver / registrar / administrar).
      </p>
      {error && <p className="mt-3 rounded-lg bg-red-50 p-2.5 text-sm text-red-700">{error}</p>}
      {hecho && <p className="mt-3 rounded-lg bg-green-50 p-2.5 text-sm text-green-800">{hecho}</p>}
      <div className="mt-3 flex justify-end">
        <button onClick={guardar} className="rounded-full bg-negro px-5 py-2 text-sm font-semibold text-oro">Guardar ajustes</button>
      </div>
    </Tarjeta>
  )
}

// ---------- Auditoría ----------
const QUE = {
  cartera_cuentas: 'Cuenta', cartera_reglas: 'Regla', cartera_regla_lineas: 'Renglón de regla',
  cartera_config: 'Ajustes', cartera_operaciones: 'Operación', cartera_reparto_lineas: 'Renglón de reparto',
}
const ACCION = { insert: 'creó', update: 'cambió', delete: 'borró' }
function resumenCambio(a) {
  const d = a.despues || a.antes || {}
  if (a.tabla === 'cartera_cuentas') return d.nombre + (a.antes && a.despues && a.antes.activa !== a.despues.activa ? (a.despues.activa ? ' (activada)' : ' (desactivada)') : '')
  if (a.tabla === 'cartera_operaciones') return `${d.numero} · ${d.estado}`
  if (a.tabla === 'cartera_reglas') return `desde ${dia(d.vigente_desde)}`
  if (a.tabla === 'cartera_regla_lineas') return `${Number(d.porcentaje)} % · fijo ${formatMoney(d.monto_fijo)}`
  if (a.tabla === 'cartera_reparto_lineas') return formatMoney(d.monto)
  if (a.tabla === 'cartera_config') return `inicio ${dia(d.inicio)} · aprobación > ${formatMoney(d.limite_aprobacion)}`
  return ''
}

function Auditoria() {
  const [filas, setFilas] = useState(null)
  const [abierta, setAbierta] = useState(false)
  useEffect(() => {
    if (!abierta) return
    supabase.from('cartera_auditoria').select('*').neq('tabla', 'cartera_regla_lineas').order('id', { ascending: false }).limit(100)
      .then(({ data }) => setFilas(data || []))
  }, [abierta])
  return (
    <Tarjeta titulo="Quién cambió qué" extra={
      <button onClick={() => setAbierta(!abierta)} className="flex items-center gap-1.5 rounded-full border border-gray-300 px-3 py-1.5 text-xs font-semibold text-tinta"><History size={14} /> {abierta ? 'Ocultar' : 'Ver los últimos 100'}</button>
    }>
      {!abierta ? <p className="text-sm text-gray-500">Cada cambio en cuentas, reglas, ajustes y operaciones queda anotado con la persona, la fecha y la hora.</p>
        : !filas ? <p className="text-sm text-gray-400">Cargando…</p>
          : filas.length === 0 ? <p className="text-sm text-gray-400">Nada todavía.</p> : (
            <ul className="max-h-96 divide-y divide-gray-100 overflow-y-auto text-sm">
              {filas.map((a) => (
                <li key={a.id} className="flex flex-wrap justify-between gap-x-3 py-1.5">
                  <span><b>{a.quien_texto || 'Sistema'}</b> {ACCION[a.accion]} {QUE[a.tabla]?.toLowerCase()} <span className="text-gray-500">{resumenCambio(a)}</span></span>
                  <span className="text-xs tabular-nums text-gray-400">{hora(a.cuando)}</span>
                </li>
              ))}
            </ul>
          )}
    </Tarjeta>
  )
}
