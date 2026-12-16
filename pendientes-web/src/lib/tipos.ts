import { createContext, useContext } from "react"

import type { Area, TipoDeArea, TipoTrabajo } from "@/lib/api"

// Los tipos de siempre (como en los commits convencionales): los de un pendiente sin área. Cada área tiene los suyos
// (fix, feat… en Desarrollo; post, campaña… en Marketing), que se crean y borran en Áreas. Cada uno con su color: el
// borde de la tarjeta lo toma.
export const TIPOS_SIN_AREA: TipoDeArea[] = [
  { clave: "feat", descripcion: "Funcionalidad nueva", color: "#059669" },
  { clave: "fix", descripcion: "Corregir un error", color: "#DC2626" },
  { clave: "refactor", descripcion: "Reorganizar código", color: "#7C3AED" },
  { clave: "perf", descripcion: "Rendimiento", color: "#EA580C" },
  { clave: "docs", descripcion: "Documentación", color: "#2563EB" },
  { clave: "test", descripcion: "Pruebas", color: "#0891B2" },
  { clave: "style", descripcion: "Diseño y estilos", color: "#DB2777" },
  { clave: "chore", descripcion: "Mantenimiento", color: "#64748B" },
  { clave: "ci", descripcion: "Despliegue e integración", color: "#CA8A04" },
]

// Las áreas del equipo, para saber los tipos de cada una sin pasarlas por todos lados. El tablero las provee.
export const AreasDeTipos = createContext<Area[]>([])

// Los tipos que puede llevar un pendiente de esa área.
export function tiposDelArea(areas: Area[], areaId: string | null | undefined): TipoDeArea[] {
  if (!areaId) return TIPOS_SIN_AREA
  return areas.find((area) => area.id === areaId)?.tipos ?? []
}

// Los de todas las áreas (y los de sin área), sin repetir clave: para lo que no es de un área sola.
export function todosLosTipos(areas: Area[]): TipoDeArea[] {
  const porClave = new Map<string, TipoDeArea>()
  for (const tipo of [...areas.flatMap((area) => area.tipos), ...TIPOS_SIN_AREA]) if (!porClave.has(tipo.clave)) porClave.set(tipo.clave, tipo)
  return [...porClave.values()]
}

// Un tipo con su color y qué es: el de su área o, si ya no está (otra área, uno borrado), el de cualquier otra.
export function tipoDe(areas: Area[], areaId: string | null | undefined, clave: TipoTrabajo | null | undefined): TipoDeArea | null {
  if (!clave) return null
  return tiposDelArea(areas, areaId).find((tipo) => tipo.clave === clave) ?? todosLosTipos(areas).find((tipo) => tipo.clave === clave) ?? null
}

export const useAreasDeTipos = () => useContext(AreasDeTipos)
export const useTiposDelArea = (areaId: string | null | undefined) => tiposDelArea(useContext(AreasDeTipos), areaId)

// El área (la primera por nombre) de una persona, como la elige el servidor al crear sin área.
export function areaDePersona(areas: Area[], perfilId: string | null | undefined): string | null {
  if (!perfilId) return null
  const suyas = areas.filter((area) => area.miembros.includes(perfilId)).sort((a, b) => a.nombre.localeCompare(b.nombre))
  return suyas[0]?.id ?? null
}

// "fix: el login falla" o "post: lanzamiento" → el tipo (si es de `tipos`) y el título sin el prefijo.
export function separarTipo(texto: string, tipos: TipoDeArea[]): { tipo: TipoTrabajo | null; texto: string } {
  const prefijo = /^\s*([\p{L}\p{N}_-]+)(?:\([^)]*\))?!?:\s*(.+)$/isu.exec(texto)
  const clave = prefijo?.[1].toLocaleLowerCase("es")
  const tipo = clave ? tipos.find((t) => t.clave === clave) : undefined
  return tipo && prefijo ? { tipo: tipo.clave, texto: prefijo[2].trim() } : { tipo: null, texto }
}
