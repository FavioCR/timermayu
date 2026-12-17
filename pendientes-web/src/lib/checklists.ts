import { useCallback, useEffect, useState } from "react"

import { api, type Checklist } from "@/lib/api"
import { useCambios } from "@/lib/cambios"

// Los días de la semana de un checklist diario, como los guarda el servidor: 1 (lunes) a 7 (domingo).
export const DIAS_SEMANA = [
  { dia: 1, corto: "L", nombre: "lunes" },
  { dia: 2, corto: "M", nombre: "martes" },
  { dia: 3, corto: "M", nombre: "miércoles" },
  { dia: 4, corto: "J", nombre: "jueves" },
  { dia: 5, corto: "V", nombre: "viernes" },
  { dia: 6, corto: "S", nombre: "sábado" },
  { dia: 7, corto: "D", nombre: "domingo" },
]

// «Todos los días», «De lunes a viernes», «De lunes a sábado» o «lunes, miércoles y viernes».
export function describirDias(dias: number[]) {
  const orden = [...dias].sort()
  if (orden.length === 7) return "Todos los días"
  if (orden.join("") === "12345") return "De lunes a viernes"
  if (orden.join("") === "123456") return "De lunes a sábado"
  if (orden.join("") === "67") return "Fines de semana"
  return new Intl.ListFormat("es", { type: "conjunction" }).format(orden.map((dia) => DIAS_SEMANA[dia - 1].nombre))
}

const fechaDelDia = new Intl.DateTimeFormat("es", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" })
const fechaCorta = new Intl.DateTimeFormat("es", { timeZone: "UTC", weekday: "short", day: "numeric" })

// El día de un checklist diario (AAAA-MM-DD): «martes, 16 de diciembre».
export const diaDeChecklist = (fecha: string) => fechaDelDia.format(new Date(`${fecha}T12:00:00Z`))
// Y corto: «mar 16».
export const diaCortoDeChecklist = (fecha: string) => fechaCorta.format(new Date(`${fecha}T12:00:00Z`)).replace(/[.,]/g, "")

// El día de mañana en la hora del equipo (Lima): su fecha (AAAA-MM-DD) y su día de la semana (1 lunes … 7 domingo).
export function mananaEnElEquipo(ahora = Date.now()) {
  const fecha = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima" }).format(new Date(ahora + 24 * 60 * 60_000))
  return { fecha, dia: new Date(`${fecha}T12:00:00Z`).getUTCDay() || 7 }
}

// Los checklists del equipo, al día: se recargan cuando alguien cambia uno.
export function useChecklists(credenciales: string) {
  const [checklists, setChecklists] = useState<Checklist[]>([])
  const cargar = useCallback(() => {
    api.checklists.listar(credenciales).then(setChecklists, () => {})
  }, [credenciales])
  useEffect(() => {
    let vigente = true
    api.checklists.listar(credenciales).then((lista) => vigente && setChecklists(lista), () => {})
    return () => {
      vigente = false
    }
  }, [credenciales])
  useCambios((cambio) => cambio.tipo === "checklists" && cargar())
  return checklists
}
