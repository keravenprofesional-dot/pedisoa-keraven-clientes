import { useEffect, useMemo, useState } from 'react'
import { X, Paperclip } from 'lucide-react'
import { supabase } from '../../lib/supabaseClient'
import { useAuth } from '../../context/AuthContext'
import { formatMoney } from '../../utils/format'
import { hoyRD, mensaje, nuevaClave, subirComprobante } from '../../utils/cartera'

// Ventanas de la CARTERA: gasto, transferencia, devolución y reparto.
// Cada una pide confirmación antes de mover dinero y manda una clave de un
// solo uso: si el botón se toca dos veces, la base lo registra una sola vez.

export const pedirTexto = (pregunta) => {
  const t = window.prompt(pregunta)
  return t && t.trim() ? t.trim() : null
}
const num = (t) => Number(String(t).replace(/,/g, ''))
const montoValido = (t) => { const n = num(t); return Number.isFinite(n) && n > 0 && Math.round(n * 100) === n * 100 }

function Ventana({ titulo, children, alCerrar, ancho = 'md:max-w-md' }) {
  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/50 md:items-center md:p-4" onClick={() => alCerrar(false)}>
      <div onClick={(e) => e.stopPropagation()} className={`flex max-h-[94vh] w-full flex-col rounded-t-2xl bg-white md:rounded-2xl ${ancho}`}>
        <div className="flex items-center justify-between border-b border-gray-100 px-5 py-3">
          <h2 className="font-display text-lg font-bold text-tinta">{titulo}</h2>
          <button onClick={() => alCerrar(false)} className="rounded-full p-1 hover:bg-gray-100" title="Cerrar"><X size={18} /></button>
        </div>
        <div className="overflow-y-auto px-5 py-4">{children}</div>
      </div>
    </div>
  )
}

function Campo({ t, children, ayuda }) {
  return (
    <label className="mb-3 block">
      <span className="mb-1 block text-xs font-semibold text-gray-600">{t}</span>
      {children}
      {ayuda && <span className="mt-1 block text-[11px] text-gray-400">{ayuda}</span>}
    </label>
  )
}
const caja = 'w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-oro focus:outline-none'

function Pie({ error, ocupado, texto, onClick, deshabilitado }) {
  return (
    <>
      {error && <p className="mb-3 rounded-lg bg-red-50 p-2.5 text-sm text-red-700">{error}</p>}
      <div className="flex justify-end">
        <button disabled={ocupado || deshabilitado} onClick={onClick} className="rounded-full bg-negro px-5 py-2 text-sm font-semibold text-oro disabled:opacity-40">
          {ocupado ? 'Guardando…' : texto}
        </button>
      </div>
    </>
  )
}

const opcionCuenta = (c) => <option key={c.id} value={c.id}>{c.nombre} — {formatMoney(c.saldo)}</option>

// ---------- Gasto ----------
export function VentanaGasto({ cuentas, alCerrar }) {
  const { profile } = useAuth()
  const [clave] = useState(nuevaClave)
  const [f, setF] = useState({ cuenta: '', monto: '', fecha: hoyRD(), descripcion: '', responsable: profile?.full_name || '', referencia: '', itbis: '' })
  const [archivo, setArchivo] = useState(null)
  const [error, setError] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const c = cuentas.find((x) => x.id === f.cuenta)
  const pon = (k) => (e) => setF({ ...f, [k]: e.target.value })

  async function guardar() {
    setError('')
    if (!c) return setError('Elige de qué cuenta sale el gasto')
    if (!montoValido(f.monto)) return setError('Escribe un monto válido (hasta 2 decimales)')
    if (num(f.monto) > Number(c.saldo)) return setError(`La cuenta solo tiene ${formatMoney(c.saldo)}`)
    if (!f.descripcion.trim()) return setError('Escribe en qué se gastó')
    if (f.itbis !== '' && (!montoValido(f.itbis) || num(f.itbis) > num(f.monto))) return setError('El ITBIS de la compra no es válido')
    if (!window.confirm(`¿Registrar el gasto de ${formatMoney(num(f.monto))} desde «${c.nombre}»?\nUna vez guardado no se edita: solo se puede revertir.`)) return
    setOcupado(true)
    try {
      const ruta = archivo ? await subirComprobante(archivo) : null
      const { data, error: e } = await supabase.rpc('cartera_gasto', {
        p_cuenta: c.id, p_monto: num(f.monto), p_fecha: f.fecha, p_descripcion: f.descripcion,
        p_responsable: f.responsable, p_referencia: f.referencia, p_comprobante: ruta, p_clave: clave, p_itbis: f.itbis === '' ? 0 : num(f.itbis),
      })
      if (e) throw e
      if (data?.estado === 'pendiente') alert('El gasto quedó esperando la aprobación del administrador.')
      alCerrar(true)
    } catch (e) { setError(mensaje(e)); setOcupado(false) }
  }

  return (
    <Ventana titulo="Registrar gasto" alCerrar={alCerrar}>
      <Campo t="Sale de la cuenta">
        <select value={f.cuenta} onChange={pon('cuenta')} className={caja}><option value="">Elegir…</option>{cuentas.map(opcionCuenta)}</select>
      </Campo>
      <div className="grid grid-cols-2 gap-3">
        <Campo t="Monto (RD$)"><input inputMode="decimal" value={f.monto} onChange={pon('monto')} className={caja} placeholder="0.00" /></Campo>
        <Campo t="Fecha"><input type="date" max={hoyRD()} value={f.fecha} onChange={pon('fecha')} className={caja} /></Campo>
      </div>
      <Campo t="En qué se gastó"><input value={f.descripcion} onChange={pon('descripcion')} maxLength={300} className={caja} placeholder="Ej.: anuncio en Instagram" /></Campo>
      <div className="grid grid-cols-2 gap-3">
        <Campo t="Responsable"><input value={f.responsable} onChange={pon('responsable')} maxLength={80} className={caja} /></Campo>
        <Campo t="Nº de comprobante"><input value={f.referencia} onChange={pon('referencia')} maxLength={80} className={caja} placeholder="Opcional" /></Campo>
      </div>
      <Campo t="ITBIS de esta compra (RD$)" ayuda="Opcional. Se le resta al ITBIS de las ventas del mes, aunque la compra no tenga comprobante fiscal.">
        <span className="flex gap-2"><input inputMode="decimal" value={f.itbis} onChange={pon('itbis')} className={caja} placeholder="0.00" />
          <button type="button" onClick={() => montoValido(f.monto) && setF({ ...f, itbis: (Math.round(num(f.monto) * 18 / 118 * 100) / 100).toFixed(2) })} className="shrink-0 rounded-lg border border-gray-300 px-3 text-xs font-semibold text-gray-600">Calcular 18 %</button></span>
      </Campo>
      <Campo t="Foto o PDF del comprobante" ayuda="Opcional. Se guarda en privado: solo lo ve quien tiene permiso de la cartera.">
        <span className="flex items-center gap-2 rounded-lg border border-dashed border-gray-300 px-3 py-2 text-sm text-gray-600">
          <Paperclip size={15} /> <span className="truncate">{archivo ? archivo.name : 'Elegir archivo'}</span>
          <input type="file" accept="image/*,application/pdf" className="hidden" onChange={(e) => setArchivo(e.target.files?.[0] || null)} />
        </span>
      </Campo>
      <Pie error={error} ocupado={ocupado} texto="Registrar gasto" onClick={guardar} />
    </Ventana>
  )
}

// ---------- Transferencia ----------
export function VentanaTransferir({ cuentas, admin, alCerrar }) {
  const [clave] = useState(nuevaClave)
  const [f, setF] = useState({ origen: '', destino: '', monto: '', fecha: hoyRD(), motivo: '' })
  const [error, setError] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const pon = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const o = cuentas.find((x) => x.id === f.origen)
  const d = cuentas.find((x) => x.id === f.destino)
  const SIN = 'sin_repartir'

  async function guardar() {
    setError('')
    if (!o) return setError('Elige de qué cuenta sale')
    if (!f.destino) return setError('Elige a qué cuenta va')
    if (f.origen === f.destino) return setError('Origen y destino son la misma cuenta')
    if (!montoValido(f.monto)) return setError('Escribe un monto válido (hasta 2 decimales)')
    if (num(f.monto) > Number(o.saldo)) return setError(`«${o.nombre}» solo tiene ${formatMoney(o.saldo)}`)
    if (!f.motivo.trim()) return setError('Escribe el motivo')
    const aDonde = f.destino === SIN ? 'Sin repartir' : d.nombre
    if (!window.confirm(`¿Pasar ${formatMoney(num(f.monto))} de «${o.nombre}» a «${aDonde}»?`)) return
    setOcupado(true)
    const { error: e } = await supabase.rpc('cartera_transferir', {
      p_origen: o.id, p_destino: f.destino === SIN ? null : f.destino, p_monto: num(f.monto), p_fecha: f.fecha, p_motivo: f.motivo, p_clave: clave,
    })
    if (e) { setError(mensaje(e)); setOcupado(false) } else alCerrar(true)
  }

  return (
    <Ventana titulo="Transferir entre cuentas" alCerrar={alCerrar}>
      <Campo t="Sale de"><select value={f.origen} onChange={pon('origen')} className={caja}><option value="">Elegir…</option>{cuentas.filter((c) => Number(c.saldo) > 0).map(opcionCuenta)}</select></Campo>
      <Campo t="Va a" ayuda={admin ? '«Sin repartir» devuelve el dinero para repartirlo de nuevo.' : null}>
        <select value={f.destino} onChange={pon('destino')} className={caja}>
          <option value="">Elegir…</option>
          {cuentas.filter((c) => c.activa && c.id !== f.origen).map(opcionCuenta)}
          {admin && <option value={SIN}>Sin repartir (para repartir de nuevo)</option>}
        </select>
      </Campo>
      <div className="grid grid-cols-2 gap-3">
        <Campo t="Monto (RD$)"><input inputMode="decimal" value={f.monto} onChange={pon('monto')} className={caja} placeholder="0.00" /></Campo>
        <Campo t="Fecha"><input type="date" max={hoyRD()} value={f.fecha} onChange={pon('fecha')} className={caja} /></Campo>
      </div>
      <Campo t="Motivo"><input value={f.motivo} onChange={pon('motivo')} maxLength={300} className={caja} placeholder="Ej.: faltó para la compra de mercancía" /></Campo>
      <p className="mb-3 text-xs text-gray-500">Mover dinero entre cuentas no cambia el total: lo que sale de una entra en la otra.</p>
      <Pie error={error} ocupado={ocupado} texto="Transferir" onClick={guardar} />
    </Ventana>
  )
}

// ---------- Devolución a una clienta ----------
export function VentanaDevolucion({ cuentas, config, sinRepartir, alCerrar }) {
  const [clave] = useState(nuevaClave)
  const elegir = config?.devoluciones === 'elegir'
  const [f, setF] = useState({ pedido: '', monto: '', fecha: hoyRD(), motivo: '', cuenta: '', referencia: '' })
  const [error, setError] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const pon = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const c = cuentas.find((x) => x.id === f.cuenta)
  const disponible = c ? Number(c.saldo) : Number(sinRepartir || 0)

  async function guardar() {
    setError('')
    if (!montoValido(f.monto)) return setError('Escribe un monto válido (hasta 2 decimales)')
    if (num(f.monto) > disponible) return setError(`${c ? `«${c.nombre}»` : 'Lo no repartido'} solo tiene ${formatMoney(disponible)}`)
    if (!f.motivo.trim()) return setError('Escribe el motivo')
    setOcupado(true)
    let pedido = null
    if (f.pedido.trim()) {
      const numero = f.pedido.trim().toUpperCase().replace(/^(\d+)$/, (n) => `KP-${n.padStart(6, '0')}`)
      const { data } = await supabase.from('orders').select('id').eq('order_number', numero).maybeSingle()
      if (!data) { setOcupado(false); return setError(`No encontré el pedido ${numero}`) }
      pedido = data.id
    }
    if (!window.confirm(`¿Registrar la devolución de ${formatMoney(num(f.monto))}${c ? ` desde «${c.nombre}»` : ''}?`)) { setOcupado(false); return }
    const { error: e } = await supabase.rpc('cartera_devolucion', {
      p_monto: num(f.monto), p_fecha: f.fecha, p_motivo: f.motivo, p_pedido: pedido, p_cuenta: c?.id || null, p_referencia: f.referencia, p_clave: clave,
    })
    if (e) { setError(mensaje(e)); setOcupado(false) } else alCerrar(true)
  }

  return (
    <Ventana titulo="Devolución a una clienta" alCerrar={alCerrar}>
      <p className="mb-3 text-xs text-gray-500">Dinero que se le devolvió a una clienta (pedido cancelado, producto dañado…). Baja lo disponible.</p>
      <div className="grid grid-cols-2 gap-3">
        <Campo t="Pedido" ayuda="Opcional. Ej.: KP-000020"><input value={f.pedido} onChange={pon('pedido')} className={caja} /></Campo>
        <Campo t="Monto (RD$)"><input inputMode="decimal" value={f.monto} onChange={pon('monto')} className={caja} placeholder="0.00" /></Campo>
      </div>
      {elegir && (
        <Campo t="Sale de">
          <select value={f.cuenta} onChange={pon('cuenta')} className={caja}>
            <option value="">Sin repartir — {formatMoney(sinRepartir)}</option>{cuentas.map(opcionCuenta)}
          </select>
        </Campo>
      )}
      {!elegir && <p className="mb-3 text-sm">Sale de lo <b>sin repartir</b> ({formatMoney(sinRepartir)}).</p>}
      <div className="grid grid-cols-2 gap-3">
        <Campo t="Fecha"><input type="date" max={hoyRD()} value={f.fecha} onChange={pon('fecha')} className={caja} /></Campo>
        <Campo t="Referencia"><input value={f.referencia} onChange={pon('referencia')} maxLength={80} className={caja} placeholder="Opcional" /></Campo>
      </div>
      <Campo t="Motivo"><input value={f.motivo} onChange={pon('motivo')} maxLength={300} className={caja} /></Campo>
      <Pie error={error} ocupado={ocupado} texto="Registrar devolución" onClick={guardar} />
    </Ventana>
  )
}

// ---------- Reparto ----------
// Paso 1: cuánto y cómo (según la regla o a mano). Paso 2: revisar, cambiar y confirmar.
export function VentanaReparto({ id: idInicial, cuentas, sinRepartir, alCerrar }) {
  const [id, setId] = useState(idInicial || null)
  const [base, setBase] = useState(String(Number(sinRepartir || 0).toFixed(2)))
  const [modo, setModo] = useState('regla')
  const [nota, setNota] = useState('')
  const [lineas, setLineas] = useState(null)
  const [op, setOp] = useState(null)
  const [error, setError] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [huboCambio, setHuboCambio] = useState(false)

  async function cargar(rid) {
    const [{ data: o }, { data: ls, error: e }] = await Promise.all([
      supabase.from('cartera_operaciones').select('*').eq('id', rid).single(),
      supabase.from('cartera_reparto_lineas').select('cuenta_id, porcentaje, monto_fijo, monto').eq('operacion_id', rid),
    ])
    if (e) return setError(mensaje(e))
    setOp(o)
    // Todas las cuentas activas, aunque el borrador no las traiga (para poder darles algo a mano).
    setLineas(cuentas.map((c) => {
      const l = ls.find((x) => x.cuenta_id === c.id)
      return { cuenta_id: c.id, nombre: c.nombre, impuesto: c.impuesto, porcentaje: Number(l?.porcentaje || 0), monto_fijo: Number(l?.monto_fijo || 0), monto: String(Number(l?.monto || 0).toFixed(2)) }
    }))
  }
  useEffect(() => { if (id) cargar(id) }, [id]) // eslint-disable-line react-hooks/exhaustive-deps

  async function preparar() {
    setError('')
    if (!montoValido(base)) return setError('Escribe cuánto vas a repartir')
    if (num(base) > Number(sinRepartir)) return setError(`Solo hay ${formatMoney(sinRepartir)} sin repartir`)
    setOcupado(true)
    const { data, error: e } = await supabase.rpc('cartera_preparar_reparto', { p_base: num(base), p_fecha: hoyRD(), p_nota: nota, p_usar_regla: modo === 'regla' })
    setOcupado(false)
    if (e) return setError(mensaje(e))
    setHuboCambio(true); setId(data)
  }

  const total = useMemo(() => (lineas || []).reduce((n, l) => n + (Number.isFinite(num(l.monto)) ? num(l.monto) : 0), 0), [lineas])
  const sumaPct = (lineas || []).reduce((n, l) => n + l.porcentaje, 0)
  const conRegla = !!op?.regla_id
  const queda = Number(sinRepartir) - total

  async function guardarLinea(l) {
    const v = num(l.monto || 0)
    if (!Number.isFinite(v) || v < 0 || Math.round(v * 100) !== v * 100) return setError(`Monto no válido en «${l.nombre}»`)
    setError('')
    const { error: e } = await supabase.rpc('cartera_cambiar_linea', { p_reparto: id, p_cuenta: l.cuenta_id, p_monto: v })
    if (e) setError(mensaje(e))
  }

  async function confirmar() {
    if (total <= 0) return setError('El reparto está en cero')
    if (queda < -0.001) return setError(`Te pasaste por ${formatMoney(-queda)}: solo hay ${formatMoney(sinRepartir)} sin repartir`)
    const aviso = conRegla && sumaPct !== 100 ? `\n\nOjo: los porcentajes de la regla suman ${sumaPct} %, no 100 %.` : ''
    if (!window.confirm(`¿Confirmar el reparto de ${formatMoney(total)}?\nQuedarán ${formatMoney(queda)} sin repartir.${aviso}\n\nUna vez confirmado no se edita: solo se puede revertir.`)) return
    setOcupado(true)
    // Guarda lo último escrito antes de confirmar.
    for (const l of lineas) {
      const { error: e } = await supabase.rpc('cartera_cambiar_linea', { p_reparto: id, p_cuenta: l.cuenta_id, p_monto: num(l.monto || 0) })
      if (e) { setOcupado(false); return setError(mensaje(e)) }
    }
    const { error: e } = await supabase.rpc('cartera_confirmar_reparto', { p_reparto: id })
    if (e) { setError(mensaje(e)); setOcupado(false) } else alCerrar(true)
  }

  async function descartar() {
    if (!window.confirm('¿Descartar este reparto sin confirmar? No se movió ningún dinero.')) return
    const { error: e } = await supabase.rpc('cartera_descartar_reparto', { p_reparto: id })
    if (e) setError(mensaje(e)); else alCerrar(true)
  }

  if (!id) {
    return (
      <Ventana titulo="Repartir el dinero" alCerrar={() => alCerrar(huboCambio)}>
        <p className="mb-3 rounded-lg bg-crema p-3 text-sm">Sin repartir ahora: <b className="tabular-nums">{formatMoney(sinRepartir)}</b></p>
        <Campo t="Cuánto vas a repartir (RD$)" ayuda="Puede ser todo o una parte; lo demás se queda sin repartir.">
          <input inputMode="decimal" value={base} onChange={(e) => setBase(e.target.value)} className={caja} />
        </Campo>
        <div className="mb-3 grid grid-cols-2 gap-2 text-sm">
          {[['regla', 'Según la regla', 'Primero los impuestos y los montos fijos; los porcentajes, sobre lo que queda.'], ['mano', 'A mano', 'Tú pones cuánto va a cada cuenta.']].map(([k, t, d]) => (
            <button key={k} onClick={() => setModo(k)} className={`rounded-xl border p-3 text-left ${modo === k ? 'border-oro bg-crema' : 'border-gray-200'}`}>
              <span className="block font-semibold text-tinta">{t}</span><span className="text-xs text-gray-500">{d}</span>
            </button>
          ))}
        </div>
        <Campo t="Nota"><input value={nota} onChange={(e) => setNota(e.target.value)} maxLength={300} className={caja} placeholder="Opcional. Ej.: primera quincena" /></Campo>
        <p className="mb-3 text-xs text-gray-500">Primero verás cómo queda. Nada se mueve hasta que confirmes.</p>
        <Pie error={error} ocupado={ocupado} texto="Ver cómo queda" onClick={preparar} />
      </Ventana>
    )
  }

  return (
    <Ventana titulo={`Reparto ${op?.numero || ''}`} alCerrar={() => alCerrar(huboCambio)} ancho="md:max-w-lg">
      {!lineas ? <p className="py-6 text-center text-sm text-gray-400">Cargando…</p> : (
        <>
          <p className="mb-3 text-sm text-gray-600">
            {conRegla ? 'Calculado con la regla. ' : 'Reparto a mano. '}Puedes cambiar cualquier monto antes de confirmar.
          </p>
          {conRegla && sumaPct !== 100 && (
            <p className="mb-3 rounded-lg bg-cremaoscura/60 p-2.5 text-sm text-tinta">La regla reparte el {sumaPct} %; lo demás se queda sin repartir.</p>
          )}
          <ul className="mb-3 divide-y divide-gray-100 rounded-xl border border-gray-100">
            {lineas.map((l, i) => (
              <li key={l.cuenta_id} className="flex items-center gap-3 px-3 py-2">
                <span className="min-w-0 flex-1 text-sm">
                  {l.nombre}
                  {l.impuesto && <span className="block text-[11px] text-oroprof">Impuesto: se aparta primero</span>}
                  {(l.porcentaje > 0 || l.monto_fijo > 0) && (
                    <span className="block text-[11px] text-gray-400">{l.monto_fijo > 0 && `${formatMoney(l.monto_fijo)} fijo`}{l.monto_fijo > 0 && l.porcentaje > 0 && ' + '}{l.porcentaje > 0 && `${l.porcentaje} %`}</span>
                  )}
                </span>
                <input inputMode="decimal" value={l.monto}
                  onChange={(e) => setLineas(lineas.map((x, j) => (j === i ? { ...x, monto: e.target.value } : x)))}
                  onBlur={() => guardarLinea(lineas[i])}
                  className="w-32 rounded-lg border border-gray-300 px-2 py-1.5 text-right text-sm tabular-nums focus:border-oro focus:outline-none" />
              </li>
            ))}
          </ul>
          <div className="mb-3 space-y-1 rounded-xl bg-crema p-3 text-sm">
            <p className="flex justify-between"><span>Sin repartir ahora</span><span className="tabular-nums">{formatMoney(sinRepartir)}</span></p>
            <p className="flex justify-between font-semibold"><span>Este reparto</span><span className="tabular-nums">{formatMoney(total)}</span></p>
            <p className={`flex justify-between ${queda < -0.001 ? 'font-bold text-red-700' : 'text-gray-600'}`}><span>{queda < -0.001 ? 'Te pasaste por' : 'Queda sin repartir'}</span><span className="tabular-nums">{formatMoney(Math.abs(queda))}</span></p>
          </div>
          {error && <p className="mb-3 rounded-lg bg-red-50 p-2.5 text-sm text-red-700">{error}</p>}
          <div className="flex justify-between gap-2">
            <button onClick={descartar} disabled={ocupado} className="rounded-full border border-gray-300 px-4 py-2 text-sm font-semibold text-gray-600">Descartar</button>
            <button onClick={confirmar} disabled={ocupado || queda < -0.001 || total <= 0} className="rounded-full bg-negro px-5 py-2 text-sm font-semibold text-oro disabled:opacity-40">
              {ocupado ? 'Confirmando…' : 'Confirmar reparto'}
            </button>
          </div>
        </>
      )}
    </Ventana>
  )
}
