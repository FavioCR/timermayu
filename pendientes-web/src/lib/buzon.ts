import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react"
import { toast } from "sonner"

import { api, esNoAutorizado, mensajeDeError, type ArchivoBuzon, type Conversacion, type Perfil } from "@/lib/api"
import { useCambios } from "@/lib/cambios"
import { sinFormato } from "@/lib/formato"
import { sonarAviso } from "@/lib/sonido"

// Cómo se llama una conversación para quien entró: la otra persona, el nombre del grupo o el asunto de la sugerencia.
export function nombreDeConversacion(conversacion: Conversacion, yo: string | null, perfilesPorId: Map<string, Perfil>) {
  if (conversacion.tipo === "grupo") return conversacion.titulo ?? "Grupo"
  if (conversacion.tipo === "sugerencia") return conversacion.titulo ?? "Sugerencia"
  const otro = conversacion.miembros.find((miembro) => miembro.perfil_id !== yo)
  return (otro && perfilesPorId.get(otro.perfil_id)?.nombre) ?? "Alguien que ya no está"
}

// La otra persona de una conversación de a dos.
export const otroDe = (conversacion: Conversacion, yo: string | null) =>
  conversacion.tipo === "directa" ? (conversacion.miembros.find((miembro) => miembro.perfil_id !== yo)?.perfil_id ?? null) : null

// Tiene algo que leer y suma en los contadores: una silenciada, solo si me mencionan.
export const llamaLaAtencion = (c: Conversacion) => c.sin_leer > 0 && (!c.silenciada || c.menciones > 0)

// mencionado: llegó un mensaje que me menciona con @.
type Aviso = { conversacion: Conversacion; nombre: string; autor: string; texto: string; mencionado: boolean }

// Las conversaciones del buzón de quien entró, al día: se recargan cuando cambia una de las suyas (el servidor solo les avisa
// a sus miembros) y al reconectar. Cuando llega un mensaje de otro en una conversación que no se está leyendo (y
// no está silenciada, o me menciona), suena y llama a `onNuevo` (para mostrar el aviso).
export function useBuzon(
  credenciales: string,
  yo: string | null,
  perfilesPorId: Map<string, Perfil>,
  { leyendo, onNuevo, onSalir }: { leyendo: string | null; onNuevo: (aviso: Aviso) => void; onSalir: () => void }
) {
  const [conversaciones, setConversaciones] = useState<Conversacion[]>([])
  // El último mensaje que se vio de cada conversación y cuántas menciones había; null: todavía no se cargó la primera vez (no se avisa de lo viejo).
  const vistos = useRef<Map<string, { ultimo: string | null; menciones: number }> | null>(null)
  const leyendoAhora = useRef(leyendo)
  const avisar = useRef(onNuevo)
  const perfiles = useRef(perfilesPorId)
  useEffect(() => {
    leyendoAhora.current = leyendo
    avisar.current = onNuevo
    perfiles.current = perfilesPorId
  })

  const recargar = useCallback(() => {
    if (!yo) return Promise.resolve()
    return api.buzon.listar(credenciales).then((lista) => {
      const antes = vistos.current
      vistos.current = new Map(lista.map((c) => [c.id, { ultimo: c.ultimo?.id ?? null, menciones: c.menciones }]))
      setConversaciones(lista)
      if (!antes) return
      const mencionado = (c: Conversacion) => c.menciones > (antes.get(c.id)?.menciones ?? 0)
      const nuevas = lista.filter(
        (c) =>
          c.ultimo &&
          c.ultimo.tipo === "mensaje" &&
          !c.ultimo.mio &&
          c.sin_leer > 0 &&
          (!c.silenciada || mencionado(c)) &&
          antes.get(c.id)?.ultimo !== c.ultimo.id &&
          !(c.id === leyendoAhora.current && document.visibilityState === "visible")
      )
      if (nuevas.length === 0) return
      void sonarAviso()
      for (const c of nuevas) {
        avisar.current({
          conversacion: c,
          nombre: nombreDeConversacion(c, yo, perfiles.current),
          autor: c.ultimo!.autor,
          texto: sinFormato(c.ultimo!.texto),
          mencionado: mencionado(c),
        })
      }
    }, (error) => {
      if (esNoAutorizado(error)) onSalir()
    })
  }, [credenciales, yo, onSalir])

  useEffect(() => {
    void recargar()
  }, [recargar])
  useCambios((cambio) => (cambio.tipo === "buzon" || cambio.tipo === "conectado") && recargar())

  // Leer una conversación la deja sin pendientes de leer enseguida, sin esperar la recarga.
  const marcarLeida = useCallback(
    (id: string) => {
      setConversaciones((actuales) => actuales.map((c) => (c.id === id && c.sin_leer > 0 ? { ...c, sin_leer: 0 } : c)))
      api.buzon.leida(credenciales, id).catch(() => {})
      // Su aviso ya no hace falta.
      toast.dismiss(`buzon-${id}`)
    },
    [credenciales]
  )

  // Lo que suma el botón del buzón: las conversaciones con algo sin leer (las silenciadas, solo si me mencionan).
  const sinLeer = conversaciones.filter(llamaLaAtencion).length
  return { conversaciones, setConversaciones, recargar, marcarLeida, sinLeer }
}

// Lo escrito y sin mandar en cada conversación: se conserva al cerrarla, al cambiar de una a otra o al verla en grande.
export const borradores = new Map<string, string>()

const alCambiarAncho = (avisar: () => void) => {
  window.addEventListener("resize", avisar)
  return () => window.removeEventListener("resize", avisar)
}
// Lo que ocupan en la barra de abajo la lista con sus márgenes y las burbujas, y cada ventana con su separación (ver barra-buzon.tsx).
const ANCHO_FIJO = 412
const ANCHO_VENTANA = 348
const MAX_VISIBLES = 3
const MAX_VENTANAS = 6

type Guardado = { lista: boolean; ventanas: string[]; minimizadas: string[] }
function barraGuardada(clave: string): Guardado {
  const vacia = { lista: false, ventanas: [], minimizadas: [] }
  try {
    return { ...vacia, ...JSON.parse(localStorage.getItem(clave) ?? "{}") }
  } catch {
    return vacia
  }
}

// La barra del buzón de abajo a la derecha: si la lista está desplegada y qué conversaciones tienen ventana, la última que se
// abrió primero (se recuerda en este navegador). Las que no caben se muestran como minimizadas.
export function useBarraBuzon(yo: string | null) {
  const clave = `pendientes.buzon.barra.${yo}`
  const [{ lista, ventanas, minimizadas }, setEstado] = useState(() => barraGuardada(clave))
  // Quién entró se sabe un instante después de abrir: ahí se lee lo suyo.
  const [claveLeida, setClaveLeida] = useState(clave)
  if (clave !== claveLeida) {
    setClaveLeida(clave)
    setEstado(barraGuardada(clave))
  }
  useEffect(() => localStorage.setItem(clave, JSON.stringify({ lista, ventanas, minimizadas })), [clave, lista, ventanas, minimizadas])
  // La ventana donde está el cursor: es la que se está leyendo (tener una abierta al costado no cuenta como leerla).
  const [activa, setActiva] = useState<string | null>(null)
  const [foco, setFoco] = useState<{ id: string } | null>(null)
  const ancho = useSyncExternalStore(alCambiarAncho, () => window.innerWidth)
  const cabe = ancho >= 768
  const caben = Math.min(MAX_VISIBLES, Math.max(1, Math.floor((ancho - ANCHO_FIJO) / ANCHO_VENTANA)))
  const visibles = cabe ? ventanas.filter((id) => !minimizadas.includes(id)).slice(0, caben) : []

  return {
    lista,
    ventanas,
    visibles,
    activa,
    foco,
    cabe,
    activar: setActiva,
    mostrarLista: (siguiente: boolean) => setEstado((e) => ({ ...e, lista: siguiente })),
    abrir: (id: string) => {
      // Si ya se ve, se queda en su lugar.
      setEstado((e) => ({
        ...e,
        ventanas: visibles.includes(id) ? e.ventanas : [id, ...e.ventanas.filter((otra) => otra !== id)].slice(0, MAX_VENTANAS),
        minimizadas: e.minimizadas.filter((otra) => otra !== id),
      }))
      setFoco({ id })
    },
    minimizar: (id: string) => {
      setActiva(null)
      setEstado((e) => ({ ...e, minimizadas: [...e.minimizadas.filter((otra) => otra !== id), id] }))
    },
    cerrar: (id: string) => {
      setActiva(null)
      setEstado((e) => ({ ...e, ventanas: e.ventanas.filter((otra) => otra !== id), minimizadas: e.minimizadas.filter((otra) => otra !== id) }))
    },
  }
}
export type BarraBuzon = ReturnType<typeof useBarraBuzon>

// Lo que se eligió para mandar y todavía no se envió: el archivo y, si es imagen o video, una url para verlo ya.
export type Adjunto = { clave: string; archivo: File; url: string | null }

export const MAX_ADJUNTOS = 30

export const seVe = (archivo: File) => /^image\/(png|jpeg|gif|webp)$/.test(archivo.type)
export const esVideo = (archivo: File) => archivo.type.startsWith("video/")

export function nuevoAdjunto(archivo: File): Adjunto {
  return { clave: crypto.randomUUID(), archivo, url: seVe(archivo) || esVideo(archivo) ? URL.createObjectURL(archivo) : null }
}
export const soltarAdjuntos = (adjuntos: Adjunto[]) => adjuntos.forEach((adjunto) => adjunto.url && URL.revokeObjectURL(adjunto.url))

// Abre un PDF o una imagen en otra pestaña; lo demás se descarga con su nombre.
export async function abrirDelBuzon(credenciales: string, archivo: ArchivoBuzon) {
  const seMuestra = archivo.tipo === "application/pdf" || archivo.tipo.startsWith("image/")
  const pestana = seMuestra ? window.open("", "_blank") : null
  try {
    const contenido = await api.buzon.descargar(credenciales, archivo.id)
    const url = URL.createObjectURL(contenido)
    if (pestana) {
      pestana.opener = null
      pestana.location.href = url
    } else {
      const enlace = document.createElement("a")
      enlace.href = url
      enlace.download = archivo.nombre
      enlace.click()
    }
    setTimeout(() => URL.revokeObjectURL(url), 5 * 60_000)
  } catch (error) {
    pestana?.close()
    toast.error(mensajeDeError(error))
  }
}

