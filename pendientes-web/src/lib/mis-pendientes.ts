import { diaConAno, diaCorto } from "@/lib/actividad"
import type { Pendiente } from "@/lib/api"
import { diasVencido, estaVencido, loQueEspera, nombrarEsperas } from "@/lib/partes"

export const grupos = ["Todos", "Por hacer", "Haciendo", "Por revisar"] as const
export type Grupo = (typeof grupos)[number]

type Fila = {
  pendiente: Pendiente
  grupo: Exclude<Grupo, "Todos">
  motivos: string[]
  prioridad: number
  fecha: string | null
  destacado: boolean
}

export function misPendientes(tarjetas: (Pendiente & { column: string })[], yo: string | null, hoy: string) {
  const vistos = new Set<string>()
  const filas: Fila[] = []
  if (!yo) return filas
  for (const tarjeta of tarjetas) {
    if (vistos.has(tarjeta.id)) continue
    // Durante un arrastre el tablero actualiza column antes que estado.
    const estado = tarjeta.column
    if (estado !== "pendiente" && estado !== "haciendo" && estado !== "hecho") continue
    const revision = estado === "hecho" && tarjeta.revisiones.find((r) => r.revisor_id === yo)
    if (estado === "hecho" ? !revision : tarjeta.perfil_id !== yo) continue
    vistos.add(tarjeta.id)
    const pendiente: Pendiente = { ...tarjeta, estado }
    const grupo = estado === "hecho" ? "Por revisar" : estado === "haciendo" ? "Haciendo" : "Por hacer"
    const fecha = estado === "hecho" ? null : pendiente.fecha_limite
    const urgente = estado !== "hecho" && !!pendiente.urgente_en
    // La devolución se borra al terminar, incluso si antes volvió a Por hacer.
    const devuelto = estado !== "hecho" && !!pendiente.rebotado_en
    const vencido = estaVencido(pendiente, hoy)
    const esperas = loQueEspera(pendiente)
    const motivos: string[] = []
    if (urgente) motivos.push("Urgente")
    if (fecha) {
      const dias = diasVencido(pendiente, hoy)
      if (vencido) motivos.push(dias === 1 ? "Venció ayer" : `Venció hace ${dias} días`)
      else if (dias === 0) motivos.push("Vence hoy")
      else if (dias === -1) motivos.push("Vence mañana")
      else motivos.push(`Vence el ${fecha.slice(0, 4) === hoy.slice(0, 4) ? diaCorto(fecha) : diaConAno(fecha)}`)
    }
    if (devuelto) motivos.push("Requiere correcciones")
    if (revision) motivos.push(revision.abierto_en ? "Revisión abierta" : "Sin abrir")
    if (esperas.length) motivos.push(`Espera a ${nombrarEsperas(esperas)}`)
    if (!fecha && !revision) motivos.push("Sin fecha límite")

    const prioridad = urgente ? 0 : vencido ? 1 : fecha === hoy ? 2 : devuelto ? 3 : revision ? 4
      : esperas.length ? 5 : fecha ? 6 : estado === "haciendo" ? 7 : 8
    filas.push({ pendiente, grupo, motivos, prioridad, fecha, destacado: urgente || vencido })
  }
  // A igualdad de prioridad y fecha, conservar el orden del tablero.
  return filas.sort((a, b) => {
    if (a.prioridad !== b.prioridad) return a.prioridad - b.prioridad
    if (a.fecha === b.fecha) return 0
    return !a.fecha || (b.fecha && a.fecha > b.fecha) ? 1 : -1
  })
}
