import type { Organizacion, Perfil, Proyecto } from "@/lib/api"

// Organizaciones y proyectos que ve quien entró. Lo privado de otros ni siquiera llega del servidor.
export type Catalogo = { organizaciones: Organizacion[]; proyectos: Proyecto[] }

export type Grupo = { organizacion: Organizacion | null; proyectos: Proyecto[] }

// Marca en los filtros (y en lo que se va a crear) a lo que no está en ninguna organización.
export const SIN_ORGANIZACION = "sin-organizacion"

// Cada organización con sus proyectos y, al final, los proyectos sueltos.
export function agrupar({ organizaciones, proyectos }: Catalogo): Grupo[] {
  const grupos: Grupo[] = organizaciones.map((organizacion) => ({
    organizacion,
    proyectos: proyectos.filter((proyecto) => proyecto.organizacion_id === organizacion.id),
  }))
  return [...grupos, { organizacion: null, proyectos: proyectos.filter((proyecto) => proyecto.organizacion_id === null) }]
}

// El «Sin proyecto» de una organización.
export const sinProyectoDe = (catalogo: Catalogo, organizacionId: string | null | undefined) =>
  catalogo.proyectos.find((proyecto) => proyecto.sin_proyecto && proyecto.organizacion_id === organizacionId)?.id ?? null

// La empresa del equipo: la compartida más antigua que ven todos. Lo que no dice su proyecto va a su «Sin proyecto»,
// igual que en el servidor.
export const organizacionPrincipal = ({ organizaciones }: Catalogo) =>
  organizaciones.filter((o) => o.compartida && !o.solo_involucrados).sort((a, b) => a.creado_en.localeCompare(b.creado_en))[0] ?? null

export function organizacionDe(catalogo: Catalogo, proyectoId: string | null) {
  const proyecto = catalogo.proyectos.find((p) => p.id === proyectoId)
  return proyecto?.organizacion_id ? (catalogo.organizaciones.find((o) => o.id === proyecto.organizacion_id) ?? null) : null
}

// A quiénes se filtra o asigna dentro de una organización: sus involucrados. Sin organización, o en una que
// todavía no tiene a nadie, son todos. `ademas` suma a quien ya tenía asignado un pendiente aunque ya no esté.
export function involucrados(perfiles: Perfil[], organizacion: Organizacion | null | undefined, ademas?: string | null) {
  if (!organizacion || organizacion.miembros.length === 0) return perfiles
  return perfiles.filter((perfil) => organizacion.miembros.includes(perfil.id) || perfil.id === ademas)
}

// Mismo orden que el servidor: por nombre, sin distinguir mayúsculas («Sin proyecto», al final).
const porNombre = (a: { nombre: string }, b: { nombre: string }) => a.nombre.localeCompare(b.nombre, "es", { sensitivity: "base" })

export const conOrganizacion = (catalogo: Catalogo, organizacion: Organizacion): Catalogo => ({
  ...catalogo,
  organizaciones: [...catalogo.organizaciones.filter((o) => o.id !== organizacion.id), organizacion].sort(porNombre),
})

// Al borrar una organización el servidor borra también sus proyectos.
export const sinOrganizacion = (catalogo: Catalogo, id: string): Catalogo => ({
  organizaciones: catalogo.organizaciones.filter((o) => o.id !== id),
  proyectos: catalogo.proyectos.filter((p) => p.organizacion_id !== id),
})

export const conProyecto = (catalogo: Catalogo, proyecto: Proyecto): Catalogo => ({
  ...catalogo,
  proyectos: [...catalogo.proyectos.filter((p) => p.id !== proyecto.id), proyecto].sort((a, b) => Number(a.sin_proyecto) - Number(b.sin_proyecto) || porNombre(a, b)),
})

export const sinProyecto = (catalogo: Catalogo, id: string): Catalogo => ({
  ...catalogo,
  proyectos: catalogo.proyectos.filter((p) => p.id !== id),
})
