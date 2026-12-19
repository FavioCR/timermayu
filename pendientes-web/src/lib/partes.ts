import type { Espera, Pendiente, Perfil } from "@/lib/api"
import { diaCorto, unirNombres } from "@/lib/actividad"

const DIA_MS = 24 * 60 * 60_000
// Desde cuántos días sin cambios una parte abierta se nombra como quieta.
const DIAS_QUIETA = 3
const ORDEN_ESTADO = { haciendo: 0, pendiente: 1, hecho: 2 } as const

export type Avance = { total: number; hechas: number }
// Lo que llama la atención de una parte, de lo más grave a lo menos.
export type Senal = { texto: string; grave?: boolean }

// El día de hoy en la hora del equipo (Lima), como AAAA-MM-DD.
export const hoyEnElEquipo = (ahora = Date.now()) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima" }).format(new Date(ahora))

const mediodia = (dia: string) => new Date(`${dia}T12:00:00Z`)

// Vencido y en espera son cosas distintas: vencido es que pasó su fecha; en espera, que falta otro pendiente.
export const estaVencido = (p: Pendiente, hoy: string) => p.estado !== "hecho" && p.fecha_limite !== null && p.fecha_limite < hoy
export const diasVencido = (p: Pendiente, hoy: string) =>
  p.fecha_limite ? Math.round((mediodia(hoy).getTime() - mediodia(p.fecha_limite).getTime()) / DIA_MS) : 0
export const loQueEspera = (p: Pendiente): Espera[] => (p.estado === "hecho" ? [] : p.espera_a.filter((e) => !e.hecha))
export const nombrarEsperas = (esperas: Espera[]) => unirNombres(esperas.map((e) => (e.numero ? `#${e.numero}` : "otro pendiente")))

// El avance de un padre. Si tiene partes que no se ven, las hechas las cuenta el servidor.
export function avanceDe(padre: Pendiente, partes: Pendiente[]): Avance {
  const total = Math.max(padre.partes_total, partes.length)
  return { total, hechas: total > partes.length ? padre.partes_hechas : partes.filter((p) => p.estado === "hecho").length }
}

// ¿Alguna espera a otra parte? Entonces van por pasos.
export const vanEnOrden = (partes: Pendiente[]) => {
  const ids = new Set(partes.map((p) => p.id))
  return partes.some((p) => p.espera_a.some((e) => ids.has(e.id)))
}

// Como las acomodaron (las nuevas, al final). Si nadie lo hizo: por pasos (cada una después de las que espera) o, si ninguna
// espera a otra, lo que se está haciendo primero.
export function ordenarPartes(partes: Pendiente[]) {
  if (partes.some((p) => p.orden_parte !== null)) {
    const lugar = (p: Pendiente) => p.orden_parte ?? Number.MAX_SAFE_INTEGER
    return [...partes].sort((a, b) => lugar(a) - lugar(b) || a.numero - b.numero)
  }
  if (!vanEnOrden(partes)) return [...partes].sort((a, b) => ORDEN_ESTADO[a.estado] - ORDEN_ESTADO[b.estado] || a.numero - b.numero)
  const porId = new Map(partes.map((p) => [p.id, p]))
  const pasos = new Map<string, number>()
  const pasoDe = (parte: Pendiente): number => {
    const sabido = pasos.get(parte.id)
    if (sabido !== undefined) return sabido
    pasos.set(parte.id, 0)
    const antes = parte.espera_a.flatMap((e) => porId.get(e.id) ?? [])
    const paso = antes.length === 0 ? 0 : Math.max(...antes.map(pasoDe)) + 1
    pasos.set(parte.id, paso)
    return paso
  }
  return [...partes].sort((a, b) => pasoDe(a) - pasoDe(b) || a.numero - b.numero)
}

// ¿Cada una espera justo a la anterior, en el orden en que se ven?
export function vanPasoAPaso(partes: Pendiente[]) {
  const ids = new Set(partes.map((p) => p.id))
  return (
    partes.length > 1 &&
    ordenarPartes(partes).every((parte, i, orden) => {
      const antes = parte.espera_a.filter((e) => ids.has(e.id))
      return i === 0 ? antes.length === 0 : antes.length === 1 && antes[0].id === orden[i - 1].id
    })
  )
}

const revisoresDe = (parte: Pendiente, perfilesPorId: Map<string, Perfil>) =>
  unirNombres(parte.revisiones.map((r) => perfilesPorId.get(r.revisor_id)?.nombre ?? "alguien"))

export function senalesDe(parte: Pendiente, perfilesPorId: Map<string, Perfil>, ahora: number): Senal[] {
  const senales: Senal[] = []
  const abierta = parte.estado !== "hecho"
  if (abierta && parte.urgente_en) senales.push({ texto: "Urgente", grave: true })
  if (abierta && parte.rebotado_en) senales.push({ texto: parte.rebote_nota ? `Rebotado: ${parte.rebote_nota}` : "Rebotado", grave: true })
  if (estaVencido(parte, hoyEnElEquipo(ahora))) senales.push({ texto: `Vencido: era para el ${diaCorto(parte.fecha_limite!)}`, grave: true })
  if (parte.incumplido_en) senales.push({ texto: "Checklist incumplido", grave: true })
  if (parte.num_observaciones > 0) {
    senales.push({ texto: parte.num_observaciones === 1 ? "1 observación sin atender" : `${parte.num_observaciones} observaciones sin atender` })
  }
  if (!abierta && parte.revisiones.length > 0) senales.push({ texto: `Espera la revisión de ${revisoresDe(parte, perfilesPorId)}` })
  if (abierta && !parte.perfil_id) senales.push({ texto: "Sin responsable" })
  const dias = Math.floor((ahora - Date.parse(parte.actualizado_en)) / DIA_MS)
  // Que no se mueva mientras espera a otro es lo normal.
  if (abierta && dias >= DIAS_QUIETA && loQueEspera(parte).length === 0) senales.push({ texto: `Sin cambios hace ${dias} días` })
  return senales
}

// Qué conviene hacer hoy con una parte y qué tan pronto (menor, antes). Null: nada.
export function paraHoy(parte: Pendiente, perfilesPorId: Map<string, Perfil>, ahora: number): { orden: number; que: string } | null {
  if (parte.estado === "hecho") {
    return parte.revisiones.length === 0 ? null : { orden: 3, que: `Revisarla: ${revisoresDe(parte, perfilesPorId)}` }
  }
  // Sin empezar y esperando a otro: hoy toca lo que espera, no esto.
  if (parte.estado === "pendiente" && loQueEspera(parte).length > 0) return null
  if (parte.urgente_en) return { orden: 0, que: "Es urgente" }
  if (parte.rebotado_en) return { orden: 1, que: "Corregir lo que pidió la revisión" }
  if (estaVencido(parte, hoyEnElEquipo(ahora))) return { orden: 2, que: "Está vencido: terminarlo o cambiarle la fecha" }
  if (!parte.perfil_id) return { orden: 6, que: "Darle un responsable" }
  if (parte.estado === "haciendo") return { orden: 4, que: "Terminarla: ya está en Haciendo" }
  return { orden: 5, que: parte.espera_a.length > 0 ? "Empezarla: ya está hecho lo que esperaba" : "Empezarla" }
}
