import { useCallback, useEffect, useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, ArrowLeftRight, Receipt, Undo2, Split, Download, Printer, Paperclip, Check, X, RotateCcw, AlertTriangle, ChevronDown } from 'lucide-react'
import { supabase } from '../../lib/supabaseClient'
import { useAuth } from '../../context/AuthContext'
import { formatMoney } from '../../utils/format'
import { dinero, conSigno, TIPOS, ESTADOS, hoyRD, periodo, nombrePeriodo, nombreMes, dia, hora, mensaje, bajarHoja, imprimirReporte, verComprobante } from '../../utils/cartera'
import { VentanaGasto, VentanaTransferir, VentanaDevolucion, VentanaReparto, pedirTexto } from './CarteraFormularios'
import CarteraAjustes from './CarteraAjustes'
import CarteraImpuestos from './CarteraImpuestos'

// CARTERA FINANCIERA
//   El dinero que de verdad entra (abonos confirmados) se reparte entre
//   cuentas internas; de cada cuenta se gasta, se transfiere o se devuelve.
//   Todo lo calcula y lo guarda la base (supabase/migrations/…cartera_financiera.sql).

const VISTAS = [['resumen', 'Resumen'], ['movimientos', 'Movimientos'], ['reportes', 'Mes por mes'], ['impuestos', 'Impuestos'], ['ajustes', 'Cuentas y reglas']]
const PERIODOS = [['dia', 'Día'], ['semana', 'Semana'], ['mes', 'Mes'], ['anio', 'Año']]

export default function Cartera() {
  const { puede } = useAuth()
  const admin = puede('cartera_admin')
  const opera = admin || puede('cartera_operar')
  const HOY = hoyRD()

  const [vista, setVista] = useState('resumen')
  const [tipo, setTipo] = useState('mes')
  const [mover, setMover] = useState(0)
  const per = useMemo(() => periodo(tipo, HOY, mover), [tipo, mover, HOY])
  const [r, setR] = useState(null)
  const [error, setError] = useState('')
  const [version, setVersion] = useState(0)
  const [ventana, setVentana] = useState(null) // { tipo, ... }
  const [cuentaFiltro, setCuentaFiltro] = useState('')

  const recargar = useCallback(() => setVersion((v) => v + 1), [])
  useEffect(() => {
    setError('')
    supabase.rpc('cartera_resumen', { p_desde: per.desde, p_hasta: per.hasta }).then(({ data, error: e }) => {
      if (e) setError(mensaje(e)); else setR(data)
    })
  }, [per.desde, per.hasta, version])

  const cuentas = r?.cuentas || []
  const activas = cuentas.filter((c) => c.activa)
  const cerrar = (huboCambio) => { setVentana(null); if (huboCambio) recargar() }

  return (
    <div className="mx-auto max-w-6xl">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-tinta">Cartera financiera</h1>
          <p className="text-sm text-gray-500">Lo que entra, cómo se reparte, lo que se gasta y lo que queda.</p>
        </div>
        {opera && r && (
          <div className="flex flex-wrap gap-2">
            {admin && <Accion icon={Split} oscuro onClick={() => setVentana({ tipo: 'reparto' })}>Repartir</Accion>}
            <Accion icon={Receipt} onClick={() => setVentana({ tipo: 'gasto' })}>Gasto</Accion>
            <Accion icon={ArrowLeftRight} onClick={() => setVentana({ tipo: 'transferir' })}>Transferir</Accion>
            <Accion icon={Undo2} onClick={() => setVentana({ tipo: 'devolucion' })}>Devolución</Accion>
          </div>
        )}
      </div>

      <nav className="mb-4 flex gap-5 overflow-x-auto border-b border-gray-200 text-sm">
        {VISTAS.filter(([k]) => k !== 'ajustes' || admin).map(([k, t]) => (
          <button key={k} onClick={() => setVista(k)}
            className={`-mb-px whitespace-nowrap border-b-2 pb-2 font-semibold ${vista === k ? 'border-oro text-tinta' : 'border-transparent text-gray-400 hover:text-tinta'}`}>
            {t}
            {k === 'movimientos' && r && Number(r.pendientes) + Number(r.borradores) > 0 && (
              <span className="ml-1.5 rounded-full bg-red-600 px-1.5 text-[10px] text-white">{Number(r.pendientes) + Number(r.borradores)}</span>
            )}
          </button>
        ))}
      </nav>

      {error && <p className="mb-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      {(vista === 'resumen' || vista === 'movimientos') && (
        <SelectorPeriodo tipo={tipo} setTipo={(t) => { setTipo(t); setMover(0) }} per={per} mover={mover} setMover={setMover} />
      )}

      {vista === 'resumen' && r && (
        <Resumen r={r} per={per} tipo={tipo} admin={admin}
          abrirCuenta={(id) => { setCuentaFiltro(id); setVista('movimientos') }}
          irA={setVista} />
      )}
      {vista === 'movimientos' && r && (
        <Movimientos per={per} cuentas={cuentas} cuentaFiltro={cuentaFiltro} setCuentaFiltro={setCuentaFiltro}
          version={version} admin={admin} recargar={recargar}
          continuarReparto={(id) => setVentana({ tipo: 'reparto', id })} />
      )}
      {vista === 'reportes' && r && <MesPorMes r={r} version={version} />}
      {vista === 'impuestos' && <CarteraImpuestos admin={admin} />}
      {vista === 'ajustes' && admin && r && <CarteraAjustes r={r} recargar={recargar} />}

      {ventana?.tipo === 'gasto' && <VentanaGasto cuentas={activas} alCerrar={cerrar} />}
      {ventana?.tipo === 'transferir' && <VentanaTransferir cuentas={cuentas} admin={admin} alCerrar={cerrar} />}
      {ventana?.tipo === 'devolucion' && <VentanaDevolucion cuentas={activas} config={r?.config} sinRepartir={r?.sin_repartir} alCerrar={cerrar} />}
      {ventana?.tipo === 'reparto' && <VentanaReparto id={ventana.id} cuentas={activas} sinRepartir={r?.sin_repartir} alCerrar={cerrar} />}
    </div>
  )
}

function Accion({ icon: Icon, children, oscuro, ...p }) {
  return (
    <button {...p} className={`flex items-center gap-1.5 rounded-full px-3.5 py-2 text-sm font-semibold ${oscuro ? 'bg-negro text-oro hover:bg-carbon' : 'border border-gray-300 bg-white text-tinta hover:border-oro'}`}>
      <Icon size={15} /> {children}
    </button>
  )
}

function SelectorPeriodo({ tipo, setTipo, per, mover, setMover }) {
  return (
    <div className="mb-4 flex flex-wrap items-center gap-3">
      <div className="flex rounded-full bg-cremaoscura p-0.5 text-xs font-semibold">
        {PERIODOS.map(([k, t]) => (
          <button key={k} onClick={() => setTipo(k)} className={`rounded-full px-3 py-1.5 ${tipo === k ? 'bg-white text-tinta shadow-sm' : 'text-gray-500'}`}>{t}</button>
        ))}
      </div>
      <div className="flex items-center gap-1">
        <button onClick={() => setMover(mover - 1)} className="rounded-full p-1.5 hover:bg-cremaoscura" title="Anterior"><ChevronLeft size={16} /></button>
        <span className="min-w-[10rem] text-center text-sm font-semibold capitalize text-tinta">{nombrePeriodo(tipo, per)}</span>
        <button onClick={() => setMover(mover + 1)} disabled={mover >= 0} className="rounded-full p-1.5 hover:bg-cremaoscura disabled:opacity-30" title="Siguiente"><ChevronRight size={16} /></button>
      </div>
    </div>
  )
}

// ---------- Resumen ----------
function Resumen({ r, per, tipo, admin, abrirCuenta, irA }) {
  const N = Number
  const sumaRegla = N(r.regla?.suma || 0)
  const activas = r.cuentas.filter((c) => c.activa)
  const inactivas = r.cuentas.filter((c) => !c.activa && N(c.saldo) !== 0)

  function bajarExcel() {
    const lineas = [
      ['Cartera Keraven', nombrePeriodo(tipo, per)], [],
      ['Ingresos del período', N(r.ingresos).toFixed(2)], ['Repartido', N(r.repartido).toFixed(2)],
      ['Gastado', N(r.gastado).toFixed(2)], ['Devuelto a clientas', N(r.devuelto).toFixed(2)],
      ['Sin repartir (hoy)', N(r.sin_repartir).toFixed(2)], ['En cuentas (hoy)', N(r.en_cuentas).toFixed(2)],
      ['Disponible total (hoy)', N(r.disponible).toFixed(2)], [],
      ['Cuenta', 'Para qué es', '% regla', 'Fijo', 'Recibido en el período', 'Gastado en el período', 'Transferido (neto)', 'Saldo hoy', 'Usado del fondo %'],
      ...r.cuentas.map((c) => [c.nombre + (c.activa ? '' : ' (desactivada)'), c.descripcion, N(c.regla?.porcentaje || 0), N(c.regla?.monto_fijo || 0).toFixed(2),
        N(c.recibido).toFixed(2), N(c.gastado).toFixed(2), N(c.transferido).toFixed(2), N(c.saldo).toFixed(2), usado(c).toFixed(1)]),
    ]
    bajarHoja(lineas, `Cartera Keraven ${nombrePeriodo(tipo, per)}`)
  }
  function imprimir() {
    try {
      imprimirReporte({
        titulo: 'Cartera financiera — Keraven', subtitulo: nombrePeriodo(tipo, per),
        cifras: [['Ingresos', formatMoney(r.ingresos)], ['Repartido', formatMoney(r.repartido)], ['Gastado', formatMoney(r.gastado)],
          ['Devuelto', formatMoney(r.devuelto)], ['Sin repartir hoy', formatMoney(r.sin_repartir)], ['Disponible hoy', formatMoney(r.disponible)]],
        tablas: [{
          titulo: 'Cuentas', numeros: [1, 2, 3, 4, 5],
          cab: ['Cuenta', '% regla', 'Recibido', 'Gastado', 'Saldo hoy', 'Usado %'],
          filas: r.cuentas.map((c) => [c.nombre, `${N(c.regla?.porcentaje || 0)} %`, formatMoney(c.recibido), formatMoney(c.gastado), formatMoney(c.saldo), `${usado(c).toFixed(0)} %`]),
        }],
      })
    } catch (e) { alert(e.message) }
  }

  return (
    <>
      {/* La franja: cuánto entró y dónde está */}
      <section className="overflow-hidden rounded-2xl bg-negro text-white">
        <div className="grid gap-5 px-5 py-5 md:grid-cols-[1.1fr_1fr]">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-orosuave">Entró en el período</p>
            <p className="mt-1 font-display text-4xl font-bold tabular-nums text-oro md:text-5xl">{formatMoney(r.ingresos)}</p>
            <p className="mt-1 text-xs text-white/60">Abonos confirmados de las clientas. Cuenta desde el {dia(r.inicio)}.</p>
            <dl className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-sm">
              <Dato t="Repartido" v={r.repartido} />
              <Dato t="Gastado" v={r.gastado} />
              {N(r.devuelto) > 0 && <Dato t="Devuelto" v={r.devuelto} />}
            </dl>
          </div>
          <div className="rounded-xl bg-white/5 p-4">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-white/60">Hoy</p>
            <Linea t="Disponible total" v={r.disponible} grande />
            <Linea t="En las cuentas" v={r.en_cuentas} />
            <Linea t="Sin repartir" v={r.sin_repartir} resaltar={N(r.sin_repartir) > 0} />
            {N(r.sin_repartir) > 0 && admin && (
              <p className="mt-2 text-xs text-orosuave">Hay dinero esperando: tócale «Repartir» arriba.</p>
            )}
          </div>
        </div>
      </section>

      {(N(r.pendientes) > 0 || N(r.borradores) > 0) && (
        <button onClick={() => irA('movimientos')} className="mt-3 flex w-full items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-left text-sm text-amber-900">
          <AlertTriangle size={16} className="shrink-0" />
          {N(r.pendientes) > 0 && <span><b>{r.pendientes}</b> gasto{N(r.pendientes) === 1 ? '' : 's'} esperando aprobación.</span>}
          {N(r.borradores) > 0 && <span><b>{r.borradores}</b> reparto{N(r.borradores) === 1 ? '' : 's'} sin confirmar.</span>}
          <span className="ml-auto font-semibold">Ver</span>
        </button>
      )}
      {r.regla && sumaRegla !== 100 && (
        <p className="mt-3 rounded-xl bg-cremaoscura/60 px-4 py-2.5 text-sm text-tinta">
          Según la regla, las cuentas se llevan el <b>{sumaRegla} %</b> de lo que entra; el {Number((100 - sumaRegla).toFixed(2))} % restante queda sin repartir.
        </p>
      )}
      {!r.regla && (
        <p className="mt-3 flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm text-amber-900">
          <AlertTriangle size={16} className="shrink-0" /> No hay regla de reparto para este mes: ponla en «Cuentas y reglas» o reparte a mano.
        </p>
      )}

      {/* Las cuentas */}
      <section className="mt-5 rounded-2xl border border-gray-100 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
          <p className="text-sm font-semibold text-tinta">Cuentas <span className="font-normal text-gray-400">· toca una para ver su historial</span></p>
          <div className="flex gap-2">
            <button onClick={bajarExcel} className="flex items-center gap-1.5 rounded-full bg-negro px-3 py-1.5 text-xs font-semibold text-oro"><Download size={14} /> Excel</button>
            <button onClick={imprimir} className="flex items-center gap-1.5 rounded-full border border-gray-300 px-3 py-1.5 text-xs font-semibold text-tinta"><Printer size={14} /> PDF</button>
          </div>
        </div>
        {activas.length === 0 && <p className="px-4 pb-6 text-center text-sm text-gray-400">No hay cuentas activas.</p>}
        <ul className="divide-y divide-gray-100 border-t border-gray-100">
          {[...activas, ...inactivas].map((c) => <FilaCuenta key={c.id} c={c} onClick={() => abrirCuenta(c.id)} />)}
        </ul>
      </section>
    </>
  )
}

const usado = (c) => { const rec = Number(c.recibido_total); return rec > 0 ? Math.min(100, (Number(c.gastado_total) / rec) * 100) : 0 }

function FilaCuenta({ c, onClick }) {
  const u = usado(c)
  const pct = Number(c.regla?.porcentaje || 0), fijo = Number(c.regla?.monto_fijo || 0)
  return (
    <li>
      <button onClick={onClick} className="grid w-full grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 px-4 py-3 text-left hover:bg-crema/60">
        <div className="min-w-0">
          <p className="font-semibold text-tinta">
            {c.nombre}
            {!c.activa && <span className="ml-2 rounded bg-gray-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-gray-500">desactivada</span>}
            <span className="ml-2 text-xs font-normal text-gray-500">
              {pct > 0 && `${pct} %`}{pct > 0 && fijo > 0 && ' + '}{fijo > 0 && `${formatMoney(fijo)} fijo`}{!pct && !fijo && 'sin regla'}
            </span>
          </p>
          <p className="truncate text-xs text-gray-500">{c.descripcion}</p>
        </div>
        <p className={`text-right font-display text-lg font-bold tabular-nums ${Number(c.saldo) > 0 ? 'text-tinta' : 'text-gray-400'}`}>{formatMoney(c.saldo)}</p>
        {/* Cuánto del fondo se ha usado (gastado ÷ recibido desde el inicio) */}
        <div className="col-span-2 flex items-center gap-3" title={`Recibido ${formatMoney(c.recibido_total)} · gastado ${formatMoney(c.gastado_total)}`}>
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-cremaoscura">
            <div className="h-full rounded-full bg-petroleo" style={{ width: `${u}%` }} />
          </div>
          <span className="w-24 text-right text-[11px] tabular-nums text-gray-500">{u.toFixed(0)} % usado</span>
        </div>
      </button>
    </li>
  )
}

function Dato({ t, v }) {
  return <div><dt className="text-xs text-white/60">{t}</dt><dd className="font-semibold tabular-nums">{formatMoney(v)}</dd></div>
}
function Linea({ t, v, grande, resaltar }) {
  return (
    <div className="mt-2 flex items-baseline justify-between gap-3">
      <span className={`text-sm ${resaltar ? 'text-orosuave' : 'text-white/75'}`}>{t}</span>
      <span className={`tabular-nums ${grande ? 'font-display text-2xl font-bold text-white' : 'font-semibold'} ${resaltar ? 'text-orosuave' : ''}`}>{formatMoney(v)}</span>
    </div>
  )
}

// ---------- Movimientos ----------
const COLOR_ESTADO = {
  borrador: 'bg-amber-100 text-amber-900', pendiente: 'bg-amber-100 text-amber-900',
  confirmada: 'bg-green-50 text-green-800', rechazada: 'bg-gray-100 text-gray-500', revertida: 'bg-gray-100 text-gray-500',
}

function Movimientos({ per, cuentas, cuentaFiltro, setCuentaFiltro, version, admin, recargar, continuarReparto }) {
  const [ops, setOps] = useState(null)
  const [abierta, setAbierta] = useState(null)
  const [error, setError] = useState('')
  const [ocupado, setOcupado] = useState(false)

  useEffect(() => {
    setOps(null); setError('')
    supabase.rpc('cartera_historial', { p_desde: per.desde, p_hasta: per.hasta, p_cuenta: cuentaFiltro || null })
      .then(({ data, error: e }) => { if (e) setError(mensaje(e)); else setOps(data || []) })
  }, [per.desde, per.hasta, cuentaFiltro, version])

  // Lo que la operación le hizo a la cuenta elegida (o el monto, si no hay cuenta elegida).
  const efecto = (o) => cuentaFiltro ? o.lineas.filter((l) => l.cuenta_id === cuentaFiltro).reduce((n, l) => n + Number(l.monto), 0) : null
  const cuenta = cuentas.find((c) => c.id === cuentaFiltro)

  async function hacer(fn) {
    setOcupado(true); setError('')
    try { const { error: e } = await fn(); if (e) throw e; recargar() } catch (e) { setError(mensaje(e)) } finally { setOcupado(false) }
  }
  const revertir = (o) => {
    const m = pedirTexto(`Revertir ${o.numero} (${TIPOS[o.tipo]} de ${formatMoney(o.monto)}).\nSe hará la operación contraria y quedará anotado.\n\n¿Por qué se revierte?`)
    if (m) hacer(() => supabase.rpc('cartera_revertir', { p_id: o.id, p_motivo: m }))
  }
  const aprobar = (o) => { if (window.confirm(`¿Aprobar el gasto ${o.numero} de ${formatMoney(o.monto)}?`)) hacer(() => supabase.rpc('cartera_decidir_gasto', { p_id: o.id, p_aprobar: true })) }
  const rechazar = (o) => { const m = pedirTexto('¿Por qué se rechaza este gasto?'); if (m) hacer(() => supabase.rpc('cartera_decidir_gasto', { p_id: o.id, p_aprobar: false, p_nota: m })) }

  function bajarExcel() {
    const cab = ['Número', 'Fecha', 'Tipo', 'Estado', 'Descripción', 'Monto', ...(cuenta ? [`Efecto en ${cuenta.nombre}`] : []), 'Cuentas', 'Responsable', 'Referencia', 'Registró', 'Registrado el']
    bajarHoja([cab, ...(ops || []).map((o) => [o.numero, dia(o.fecha), TIPOS[o.tipo], ESTADOS[o.estado], o.descripcion || '', Number(o.monto).toFixed(2),
      ...(cuenta ? [efecto(o).toFixed(2)] : []),
      o.lineas.map((l) => `${l.cuenta} ${Number(l.monto) > 0 ? '+' : ''}${Number(l.monto).toFixed(2)}`).join(' | '),
      o.responsable || '', o.referencia || '', o.creado_por_texto || '', hora(o.creado_en)])], `Movimientos cartera ${per.desde} a ${per.hasta}${cuenta ? ' ' + cuenta.nombre : ''}`)
  }

  return (
    <section className="rounded-2xl border border-gray-100 bg-white">
      <div className="flex flex-wrap items-center gap-2 px-4 py-3">
        <select value={cuentaFiltro} onChange={(e) => setCuentaFiltro(e.target.value)} className="rounded-full border border-gray-300 bg-white px-3 py-1.5 text-sm">
          <option value="">Todas las cuentas</option>
          {cuentas.map((c) => <option key={c.id} value={c.id}>{c.nombre}{c.activa ? '' : ' (desactivada)'}</option>)}
        </select>
        {cuenta && <span className="text-sm text-gray-500">Saldo hoy: <b className="text-tinta">{formatMoney(cuenta.saldo)}</b></span>}
        <button onClick={bajarExcel} disabled={!ops?.length} className="ml-auto flex items-center gap-1.5 rounded-full bg-negro px-3 py-1.5 text-xs font-semibold text-oro disabled:opacity-40"><Download size={14} /> Excel</button>
      </div>
      {error && <p className="mx-4 mb-3 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {!ops && !error && <p className="px-4 py-8 text-center text-sm text-gray-400">Cargando…</p>}
      {ops?.length === 0 && <p className="px-4 pb-8 pt-2 text-center text-sm text-gray-400">No hay movimientos en este período.</p>}
      <ul className="divide-y divide-gray-100 border-t border-gray-100">
        {ops?.map((o) => {
          const ef = efecto(o)
          const abierto = abierta === o.id
          return (
            <li key={o.id} className={o.estado === 'revertida' || o.estado === 'rechazada' ? 'opacity-60' : ''}>
              <button onClick={() => setAbierta(abierto ? null : o.id)} className="grid w-full grid-cols-[auto_1fr_auto] items-center gap-3 px-4 py-2.5 text-left hover:bg-crema/60">
                <span className="w-20 text-xs tabular-nums text-gray-500">{dia(o.fecha)}</span>
                <span className="min-w-0">
                  <span className="text-sm font-semibold text-tinta">{TIPOS[o.tipo]}</span>
                  <span className="ml-2 font-mono text-[11px] text-gray-400">{o.numero}</span>
                  {o.estado !== 'confirmada' && <span className={`ml-2 rounded px-1.5 py-0.5 text-[10px] font-semibold ${COLOR_ESTADO[o.estado]}`}>{ESTADOS[o.estado]}</span>}
                  <span className="block truncate text-xs text-gray-500">{o.descripcion || o.lineas.map((l) => l.cuenta).join(', ')}</span>
                </span>
                <span className="flex items-center gap-2">
                  <span className={`text-right text-sm font-semibold tabular-nums ${ef == null ? 'text-tinta' : ef < 0 ? 'text-red-700' : 'text-green-700'}`}>
                    {ef == null ? formatMoney(o.monto) : conSigno(ef)}
                  </span>
                  <ChevronDown size={14} className={`text-gray-400 transition ${abierto ? 'rotate-180' : ''}`} />
                </span>
              </button>
              {abierto && (
                <div className="space-y-2 bg-crema/40 px-4 pb-3 pt-1 text-sm">
                  {(o.lineas.length ? o.lineas : o.renglones).map((l, i) => (
                    <p key={i} className="flex justify-between gap-3 border-b border-dashed border-gray-200 py-1">
                      <span>{l.cuenta}{l.porcentaje > 0 && <span className="text-xs text-gray-400"> · {Number(l.porcentaje)} %</span>}</span>
                      <span className={`tabular-nums ${Number(l.monto) < 0 ? 'text-red-700' : ''}`}>{dinero(l.monto)}</span>
                    </p>
                  ))}
                  <p className="text-xs text-gray-500">
                    Registró {o.creado_por_texto || '—'} el {hora(o.creado_en)}
                    {o.responsable && o.responsable !== o.creado_por_texto && <> · Responsable: {o.responsable}</>}
                    {o.decidido_por_texto && <> · {o.estado === 'rechazada' ? 'Rechazó' : 'Confirmó'} {o.decidido_por_texto} el {hora(o.decidido_en)}</>}
                    {o.referencia && <> · Ref. {o.referencia}</>}
                    {o.pedido && <> · Pedido {o.pedido}</>}
                  </p>
                  {o.motivo && <p className="text-xs text-gray-600">Motivo: {o.motivo}</p>}
                  {o.revertida_por && <p className="text-xs font-semibold text-gray-600">Revertida con {o.revertida_por} por {o.revertido_por_texto}</p>}
                  {o.revierte_numero && <p className="text-xs font-semibold text-gray-600">Revierte {o.revierte_numero}</p>}
                  <div className="flex flex-wrap gap-2 pt-1">
                    {o.comprobante && (
                      <button onClick={() => verComprobante(o.comprobante).catch((e) => setError(e.message))} className="flex items-center gap-1 rounded-full border border-gray-300 px-3 py-1 text-xs font-semibold"><Paperclip size={13} /> Ver comprobante</button>
                    )}
                    {admin && o.estado === 'borrador' && (
                      <button onClick={() => continuarReparto(o.id)} className="rounded-full bg-negro px-3 py-1 text-xs font-semibold text-oro">Revisar y confirmar</button>
                    )}
                    {admin && o.estado === 'pendiente' && (<>
                      <button disabled={ocupado} onClick={() => aprobar(o)} className="flex items-center gap-1 rounded-full bg-green-700 px-3 py-1 text-xs font-semibold text-white"><Check size={13} /> Aprobar</button>
                      <button disabled={ocupado} onClick={() => rechazar(o)} className="flex items-center gap-1 rounded-full border border-gray-300 px-3 py-1 text-xs font-semibold"><X size={13} /> Rechazar</button>
                    </>)}
                    {admin && o.estado === 'confirmada' && o.tipo !== 'reverso' && (
                      <button disabled={ocupado} onClick={() => revertir(o)} className="flex items-center gap-1 rounded-full border border-red-200 px-3 py-1 text-xs font-semibold text-red-700"><RotateCcw size={13} /> Revertir</button>
                    )}
                  </div>
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

// ---------- Mes por mes (comparación) ----------
function MesPorMes({ r, version }) {
  const [meses, setMeses] = useState(null)
  const [cobros, setCobros] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    supabase.rpc('cartera_por_mes').then(({ data, error: e }) => { if (e) setError(mensaje(e)); else setMeses(data || []) })
  }, [version])

  const tope = Math.max(1, ...(meses || []).map((m) => Number(m.ingresos)))
  const nombres = r.cuentas.map((c) => c.nombre)

  function bajarExcel() {
    bajarHoja([
      ['Mes', 'Ingresos', 'Repartido', 'Gastado', ...nombres.flatMap((n) => [`${n} recibido`, `${n} gastado`])],
      ...meses.map((m) => [nombreMes(m.mes), Number(m.ingresos).toFixed(2), Number(m.repartido).toFixed(2), Number(m.gastado).toFixed(2),
        ...nombres.flatMap((n) => [Number(m.por_cuenta?.[n]?.recibido || 0).toFixed(2), Number(m.por_cuenta?.[n]?.gastado || 0).toFixed(2)])]),
    ], 'Cartera Keraven mes por mes')
  }
  function imprimir() {
    try {
      imprimirReporte({
        titulo: 'Cartera financiera — mes por mes', subtitulo: `Desde ${nombreMes(r.inicio)}`,
        cifras: [['Ingresos desde el inicio', formatMoney(r.ingresos_total)], ['Disponible hoy', formatMoney(r.disponible)], ['Sin repartir hoy', formatMoney(r.sin_repartir)]],
        tablas: [{ titulo: 'Comparación', numeros: [1, 2, 3], cab: ['Mes', 'Ingresos', 'Repartido', 'Gastado'],
          filas: meses.map((m) => [nombreMes(m.mes), formatMoney(m.ingresos), formatMoney(m.repartido), formatMoney(m.gastado)]) }],
      })
    } catch (e) { alert(e.message) }
  }
  const verCobros = (m) => {
    const fin = new Date(m.mes.slice(0, 4), Number(m.mes.slice(5, 7)), 0)
    setCobros({ mes: m.mes, filas: null })
    supabase.rpc('cartera_cobros', { p_desde: m.mes, p_hasta: `${m.mes.slice(0, 8)}${String(fin.getDate()).padStart(2, '0')}` })
      .then(({ data, error: e }) => setCobros({ mes: m.mes, filas: e ? [] : data, error: e && mensaje(e) }))
  }

  if (error) return <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>
  if (!meses) return <p className="py-8 text-center text-sm text-gray-400">Cargando…</p>
  return (
    <section className="rounded-2xl border border-gray-100 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
        <p className="text-sm font-semibold text-tinta">Ingresos de cada mes <span className="font-normal text-gray-400">· toca un mes para ver de dónde salió</span></p>
        <div className="flex gap-2">
          <button onClick={bajarExcel} className="flex items-center gap-1.5 rounded-full bg-negro px-3 py-1.5 text-xs font-semibold text-oro"><Download size={14} /> Excel</button>
          <button onClick={imprimir} className="flex items-center gap-1.5 rounded-full border border-gray-300 px-3 py-1.5 text-xs font-semibold text-tinta"><Printer size={14} /> PDF</button>
        </div>
      </div>
      <div className="overflow-x-auto border-t border-gray-100">
        <table className="w-full min-w-[36rem] text-sm">
          <thead className="bg-cremaoscura text-left text-[11px] uppercase tracking-wide text-tinta">
            <tr><th className="px-3 py-2">Mes</th><th className="w-[40%] px-3 py-2">Ingresos</th><th className="px-3 py-2 text-right">Repartido</th><th className="px-3 py-2 text-right">Gastado</th></tr>
          </thead>
          <tbody>
            {meses.map((m) => (
              <tr key={m.mes} onClick={() => verCobros(m)} className={`cursor-pointer border-b border-gray-100 hover:bg-crema/60 ${cobros?.mes === m.mes ? 'bg-crema' : ''}`}>
                <td className="px-3 py-2 capitalize">{nombreMes(m.mes)}</td>
                <td className="px-3 py-2">
                  <div className="flex items-center gap-2" title={`Ingresos ${formatMoney(m.ingresos)}`}>
                    <div className="h-3 flex-1"><div className="h-3 rounded-r bg-oro" style={{ width: `${(Number(m.ingresos) / tope) * 100}%`, minWidth: Number(m.ingresos) > 0 ? 3 : 0 }} /></div>
                    <span className="w-28 text-right font-semibold tabular-nums">{formatMoney(m.ingresos)}</span>
                  </div>
                </td>
                <td className="px-3 py-2 text-right tabular-nums">{formatMoney(m.repartido)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{formatMoney(m.gastado)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {cobros && (
        <div className="border-t border-gray-100 px-4 py-3">
          <p className="mb-2 text-sm font-semibold capitalize text-tinta">Cobros de {nombreMes(cobros.mes)}</p>
          {!cobros.filas && <p className="text-sm text-gray-400">Cargando…</p>}
          {cobros.error && <p className="text-sm text-red-700">{cobros.error}</p>}
          {cobros.filas?.length === 0 && !cobros.error && <p className="text-sm text-gray-400">No hubo cobros.</p>}
          <ul className="text-sm">
            {cobros.filas?.map((c, i) => (
              <li key={i} className="flex justify-between gap-3 border-b border-dashed border-gray-200 py-1">
                <span><span className="tabular-nums text-gray-500">{dia(c.fecha)}</span> · {c.pedido} · {c.cliente}{c.cancelado && <span className="ml-1 text-xs font-semibold text-red-700">(pedido cancelado)</span>}</span>
                <span className="tabular-nums">{formatMoney(c.monto)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}
