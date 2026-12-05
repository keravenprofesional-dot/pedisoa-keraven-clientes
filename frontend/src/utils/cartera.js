import { supabase } from '../lib/supabaseClient'
import { formatMoney } from './format'

// Herramientas de la CARTERA FINANCIERA: períodos, nombres, hojas de Excel,
// reporte para imprimir/PDF y comprobantes (depósito privado).

export const TIPOS = {
  reparto: 'Reparto',
  gasto: 'Gasto',
  transferencia: 'Transferencia',
  devolucion: 'Devolución',
  reverso: 'Reverso',
}
export const ESTADOS = {
  borrador: 'Sin confirmar',
  pendiente: 'Espera aprobación',
  confirmada: 'Confirmada',
  rechazada: 'Rechazada',
  revertida: 'Revertida',
}

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']

// Fechas como 'AAAA-MM-DD' en hora de RD, sin pelear con zonas horarias.
export function hoyRD() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santo_Domingo' }).format(new Date())
}
const aFecha = (t) => { const [a, m, d] = t.split('-').map(Number); return new Date(a, m - 1, d) }
const aTexto = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

// Período que contiene 'fecha' según el tipo; 'n' lo mueve hacia atrás o adelante.
export function periodo(tipo, fecha, n = 0) {
  const d = aFecha(fecha)
  let desde, hasta
  if (tipo === 'dia') {
    desde = new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); hasta = desde
  } else if (tipo === 'semana') {
    const lunes = new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7) + 7 * n)
    desde = lunes; hasta = new Date(lunes.getFullYear(), lunes.getMonth(), lunes.getDate() + 6)
  } else if (tipo === 'anio') {
    desde = new Date(d.getFullYear() + n, 0, 1); hasta = new Date(d.getFullYear() + n, 11, 31)
  } else {
    desde = new Date(d.getFullYear(), d.getMonth() + n, 1); hasta = new Date(d.getFullYear(), d.getMonth() + n + 1, 0)
  }
  return { desde: aTexto(desde), hasta: aTexto(hasta) }
}

export function nombrePeriodo(tipo, { desde, hasta }) {
  const a = aFecha(desde), b = aFecha(hasta)
  if (tipo === 'dia') return a.toLocaleDateString('es-DO', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
  if (tipo === 'semana') return `${a.getDate()} ${MESES[a.getMonth()].slice(0, 3)} – ${b.getDate()} ${MESES[b.getMonth()].slice(0, 3)} ${b.getFullYear()}`
  if (tipo === 'anio') return String(a.getFullYear())
  return `${MESES[a.getMonth()]} ${a.getFullYear()}`
}
export const nombreMes = (t) => { const d = aFecha(String(t).slice(0, 10)); return `${MESES[d.getMonth()]} ${d.getFullYear()}` }
export const dia = (t) => t ? aFecha(String(t).slice(0, 10)).toLocaleDateString('es-DO', { day: '2-digit', month: '2-digit', year: 'numeric' }) : ''
export const hora = (t) => t ? new Date(t).toLocaleString('es-DO', { day: '2-digit', month: '2-digit', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : ''

// Primer día de este mes y de los 5 siguientes (para las reglas).
export function mesesDesde(hoy, cuantos = 6) {
  const d = aFecha(hoy)
  return Array.from({ length: cuantos }, (_, i) => aTexto(new Date(d.getFullYear(), d.getMonth() + i, 1)))
}

// Clave de un solo uso por formulario: si el botón llega dos veces, la base lo hace una sola.
export const nuevaClave = () => crypto.randomUUID()

// Mensaje de la base, limpio para la persona.
export const mensaje = (err) => String(err?.message || err || 'Algo salió mal').replace(/^.*?ERROR:\s*/, '')

// ---------- Excel (hoja que abre Excel con tildes) ----------
export function bajarHoja(lineas, nombre) {
  const txt = lineas.map((l) => l.map((c) => String(c ?? '').replace(/[\t\n]/g, ' ')).join('\t')).join('\r\n')
  const bytes = new Uint8Array(2 + txt.length * 2)
  bytes[0] = 0xFF; bytes[1] = 0xFE
  for (let i = 0; i < txt.length; i++) { const c = txt.charCodeAt(i); bytes[2 + i * 2] = c & 255; bytes[3 + i * 2] = c >> 8 }
  const url = URL.createObjectURL(new Blob([bytes], { type: 'text/csv;charset=utf-16le' }))
  const a = document.createElement('a')
  a.href = url; a.download = `${nombre}.csv`
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}

// ---------- Reporte para imprimir o guardar en PDF ----------
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
export function imprimirReporte({ titulo, subtitulo, cifras, tablas }) {
  const v = window.open('', '_blank')
  if (!v) throw new Error('El navegador bloqueó la ventana. Permite ventanas emergentes para este sitio.')
  const tabla = (t) => `
    <h2>${esc(t.titulo)}</h2>
    <table><thead><tr>${t.cab.map((c, i) => `<th class="${t.numeros?.includes(i) ? 'n' : ''}">${esc(c)}</th>`).join('')}</tr></thead>
    <tbody>${t.filas.map((f) => `<tr>${f.map((c, i) => `<td class="${t.numeros?.includes(i) ? 'n' : ''}">${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`
  v.document.write(`<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>${esc(titulo)}</title>
    <style>
      body{font-family:Inter,Arial,sans-serif;color:#2B2522;margin:28px}
      h1{font-size:20px;margin:0}.sub{color:#666;font-size:12px;margin:2px 0 16px}
      h2{font-size:13px;text-transform:uppercase;letter-spacing:.06em;margin:22px 0 6px;color:#8C6A14}
      .cifras{display:flex;flex-wrap:wrap;gap:8px 28px;border-top:2px solid #D4A431;border-bottom:1px solid #ddd;padding:10px 0}
      .cifras div{font-size:11px;color:#666}.cifras b{display:block;font-size:15px;color:#111}
      table{width:100%;border-collapse:collapse;font-size:11px}th{background:#F3EADA;text-align:left}
      th,td{border:1px solid #e3e3e3;padding:4px 6px}.n{text-align:right;font-variant-numeric:tabular-nums}
      @media print{body{margin:12mm}}
    </style></head><body>
    <h1>${esc(titulo)}</h1><p class="sub">${esc(subtitulo)} · impreso el ${esc(new Date().toLocaleString('es-DO'))}</p>
    <div class="cifras">${cifras.map(([k, val]) => `<div>${esc(k)}<b>${esc(val)}</b></div>`).join('')}</div>
    ${tablas.map(tabla).join('')}
    <script>window.onload=()=>{window.print()}</script></body></html>`)
  v.document.close()
}
// Con el signo delante: −RD$6,500.00 (formatMoney pone RD$-6,500.00).
export const dinero = (x) => (Number(x) < 0 ? '−' + formatMoney(-Number(x)) : formatMoney(x))
export const conSigno = (x) => (Number(x) > 0 ? '+' : '') + dinero(x)

// ---------- Comprobantes ----------
const LADO = 1400
async function achicar(archivo) {
  const img = await createImageBitmap(archivo)
  const k = Math.min(1, LADO / Math.max(img.width, img.height))
  const c = document.createElement('canvas')
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k)
  const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height)
  ctx.drawImage(img, 0, 0, c.width, c.height); img.close?.()
  const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85))
  if (!blob) throw new Error('No se pudo preparar la foto')
  return blob
}

// Sube la foto o el PDF del comprobante y devuelve su ruta (no es pública).
export async function subirComprobante(archivo) {
  const esPdf = archivo.type === 'application/pdf'
  if (!esPdf && !archivo.type.startsWith('image/')) throw new Error('El comprobante debe ser una foto o un PDF')
  if (esPdf && archivo.size > 5 * 1024 * 1024) throw new Error('Ese PDF pesa más de 5 MB')
  const cuerpo = esPdf ? archivo : await achicar(archivo)
  const ruta = `${new Date().getFullYear()}/${crypto.randomUUID()}.${esPdf ? 'pdf' : 'jpg'}`
  const { error } = await supabase.storage.from('comprobantes').upload(ruta, cuerpo, { contentType: esPdf ? 'application/pdf' : 'image/jpeg' })
  if (error) throw new Error(/security|authorized/i.test(error.message) ? 'No tienes permiso para subir comprobantes' : 'No se pudo subir el comprobante. Revisa tu conexión.')
  return ruta
}

// Abre el comprobante con un enlace que vence en 5 minutos.
export async function verComprobante(ruta) {
  const { data, error } = await supabase.storage.from('comprobantes').createSignedUrl(ruta, 300)
  if (error) throw new Error('No se pudo abrir el comprobante')
  window.open(data.signedUrl, '_blank', 'noopener')
}
