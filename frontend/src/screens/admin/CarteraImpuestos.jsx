import { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { supabase } from '../../lib/supabaseClient'
import { formatMoney } from '../../utils/format'
import { hoyRD, nombreMes, dia, mensaje } from '../../utils/cartera'

// CARTERA → Impuestos: cuánto y para cuándo se le paga a la DGII cada mes,
// explicado renglón por renglón. Solo informa: no mueve dinero.

const mover = (mes, n) => { const [a, m] = mes.split('-').map(Number); const d = new Date(a, m - 1 + n, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01` }
const diaLargo = (t) => new Date(`${t}T12:00:00`).toLocaleDateString('es-DO', { weekday: 'long', day: 'numeric', month: 'long' })

export default function CarteraImpuestos({ admin }) {
  const actual = hoyRD().slice(0, 8) + '01'
  const [mes, setMes] = useState(actual)
  const [d, setD] = useState(null)
  const [error, setError] = useState('')
  const [montos, setMontos] = useState(null)
  const [version, setVersion] = useState(0)

  useEffect(() => {
    setD(null); setError('')
    supabase.rpc('cartera_impuestos', { p_mes: mes }).then(({ data, error: e }) => {
      if (e) setError(mensaje(e)); else { setD(data); setMontos({ anticipo: String(Number(data.anticipo)), residuos: String(Number(data.residuos)) }) }
    })
  }, [mes, version])

  async function guardarMontos() {
    const a = Number(montos.anticipo), r = Number(montos.residuos)
    if (!Number.isFinite(a) || a < 0 || !Number.isFinite(r) || r < 0) return setError('Los montos no son válidos')
    const { error: e } = await supabase.rpc('cartera_guardar_impuestos', { p_anticipo: a, p_residuos: r })
    if (e) setError(mensaje(e)); else setVersion((v) => v + 1)
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-1">
        <button onClick={() => setMes(mover(mes, -1))} className="rounded-full p-1.5 hover:bg-cremaoscura" title="Mes anterior"><ChevronLeft size={16} /></button>
        <span className="min-w-[10rem] text-center text-sm font-semibold capitalize text-tinta">{nombreMes(mes)}</span>
        <button onClick={() => setMes(mover(mes, 1))} disabled={mes >= actual} className="rounded-full p-1.5 hover:bg-cremaoscura disabled:opacity-30" title="Mes siguiente"><ChevronRight size={16} /></button>
      </div>
      {error && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {!d && !error && <p className="py-8 text-center text-sm text-gray-400">Calculando…</p>}
      {d && (
        <>
          <section className="rounded-2xl bg-negro p-5 text-white">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-orosuave">A pagar a la DGII por <span className="normal-case">{nombreMes(mes)}</span></p>
            <p className="mt-1 font-display text-4xl font-bold tabular-nums text-oro">{formatMoney(d.total_dgii)}</p>
            <p className="mt-1 text-sm text-white/70">ITBIS {formatMoney(d.itbis)} + anticipo {formatMoney(d.anticipo)}</p>
          </section>

          <section className="rounded-2xl border border-gray-100 bg-white">
            <Renglon titulo="ITBIS (formulario IT-1)" monto={d.itbis} vence={d.itbis_vence}>
              Vendiste <b>{formatMoney(d.vendido)}</b> en productos ({d.pedidos} pedido{Number(d.pedidos) === 1 ? '' : 's'}, sin cancelados, ya con descuentos).
              Como el precio trae el ITBIS incluido, el ITBIS es {formatMoney(d.vendido)} × 18 ÷ 118 = <b>{formatMoney(d.itbis)}</b>.
              Eso es {formatMoney(d.itbis_ventas)} de ITBIS en ventas.
              {Number(d.itbis_compras) > 0 ? <> Menos el ITBIS que pagaste en {d.compras} compra{Number(d.compras) === 1 ? '' : 's'}: −{formatMoney(d.itbis_compras)}.</> : ' No has anotado ITBIS de compras este mes (se anota al registrar cada gasto).'}
              {Number(d.saldo_a_favor) > 0 && <> Te queda <b>{formatMoney(d.saldo_a_favor)}</b> a favor.</>}
            </Renglon>
            <Renglon titulo="Anticipo del Impuesto sobre la Renta" monto={d.anticipo} vence={d.anticipo_vence}>
              Monto fijo que te indicó la DGII. Se paga cada mes, aunque vendas poco.
            </Renglon>
            <Renglon titulo="Residuos sólidos (ayuntamiento)" monto={d.residuos}>
              {Number(d.residuos) > 0 ? 'Monto fijo al mes. No es de la DGII: se paga al ayuntamiento.' : 'Todavía no has puesto el monto: escríbelo abajo.'}
            </Renglon>
            <div className="flex justify-between border-t-2 border-gray-200 px-4 py-3 font-semibold">
              <span>Total del mes (DGII + ayuntamiento)</span><span className="tabular-nums">{formatMoney(d.total_mes)}</span>
            </div>
          </section>
          {d.apartado && Object.keys(d.apartado).length > 0 && (
            <section className="rounded-2xl border border-gray-100 bg-white p-4">
              <p className="mb-2 text-sm font-semibold text-tinta">Apartado en las cuentas de impuestos</p>
              {[['itbis', d.itbis], ['anticipo', d.anticipo], ['residuos', d.residuos]].filter(([k]) => d.apartado[k]).map(([k, debe]) => {
                const a = d.apartado[k], dif = Number(a.saldo) - Number(debe)
                return (
                  <p key={k} className="flex justify-between gap-3 border-t border-gray-100 py-1.5 text-sm first-of-type:border-t-0">
                    <span>{a.nombre}{!a.activa && ' (desactivada)'}</span>
                    <span className="tabular-nums">{formatMoney(a.saldo)} <span className={`text-xs ${dif < 0 ? 'text-red-700' : 'text-gray-500'}`}>{dif < 0 ? `faltan ${formatMoney(-dif)}` : dif > 0 ? `sobran ${formatMoney(dif)}` : 'completo'}</span></span>
                  </p>
                )
              })}
              <p className="mt-1 text-xs text-gray-500">Cada reparto aparta primero los impuestos. Cuando pagues, registra el pago como gasto desde esa cuenta.</p>
            </section>
          )}
          <p className="text-xs text-gray-500">Las fechas son las que se usan en general (ITBIS el 20 y anticipo el 15 del mes siguiente; si cae en fin de semana, el lunes). Confírmalas con tu contador. Esta pestaña solo calcula: no mueve dinero.</p>

          {admin && montos && (
            <section className="rounded-2xl border border-gray-100 bg-white p-4">
              <p className="mb-3 text-sm font-semibold text-tinta">Montos fijos de cada mes</p>
              <div className="flex flex-wrap items-end gap-3">
                <label className="text-sm">Anticipo (RD$)<input inputMode="decimal" value={montos.anticipo} onChange={(e) => setMontos({ ...montos, anticipo: e.target.value })} className="mt-1 block w-32 rounded-lg border border-gray-300 px-3 py-2 text-right" /></label>
                <label className="text-sm">Residuos sólidos (RD$)<input inputMode="decimal" value={montos.residuos} onChange={(e) => setMontos({ ...montos, residuos: e.target.value })} className="mt-1 block w-32 rounded-lg border border-gray-300 px-3 py-2 text-right" /></label>
                <button onClick={guardarMontos} className="rounded-full bg-negro px-4 py-2 text-sm font-semibold text-oro">Guardar</button>
              </div>
            </section>
          )}
        </>
      )}
    </div>
  )
}

function Renglon({ titulo, monto, vence, info, children }) {
  return (
    <div className="border-b border-gray-100 px-4 py-3 last:border-b-0">
      <div className="flex items-baseline justify-between gap-3">
        <p className={`font-semibold ${info ? 'text-gray-600' : 'text-tinta'}`}>{titulo}</p>
        <p className={`font-display text-lg font-bold tabular-nums ${info ? 'text-gray-500' : 'text-tinta'}`}>{formatMoney(monto)}</p>
      </div>
      <p className="mt-0.5 text-sm text-gray-600">{children}</p>
      {vence && <p className="mt-1 text-xs font-semibold text-oroprof">Pagar a más tardar el {diaLargo(vence)} ({dia(vence)})</p>}
    </div>
  )
}
