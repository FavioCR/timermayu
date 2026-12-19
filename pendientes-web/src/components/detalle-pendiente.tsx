import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react"
import { ArrowLeft, Check, CheckCheck, Forward, History, Link2, ListChecks, ListTree, Lock, MessageCircle, MessageSquare, ScanEye, Trash2, Users } from "lucide-react"
import { toast } from "sonner"

import { Aprobacion } from "@/components/aprobacion"
import { ArchivosPendiente } from "@/components/archivos"
import { ChatPendiente } from "@/components/chat-pendiente"
import { ChecklistPendiente } from "@/components/checklist-pendiente"
import type { DocumentoDescripcion } from "@/components/editor-descripcion"
import { EtiquetasSelector } from "@/components/etiquetas-selector"
import { HistorialPendiente } from "@/components/historial"
import { Observaciones } from "@/components/observaciones"
import { puedeSerParte } from "@/lib/hacer-parte"
import { ParteDe, PartesPendiente } from "@/components/partes-pendiente"
import { PerfilAvatar } from "@/components/perfil-avatar"
import { ProyectoCombobox } from "@/components/proyecto-combobox"
import { AvisoRebote } from "@/components/rebotar-dialog"
import { RevisoresSelector } from "@/components/revisores-selector"
import { TipoSelect } from "@/components/tipo-select"
import { CamposDePlazo } from "@/components/plazos"
import { CamposUrgente } from "@/components/urgente"
import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import {
  api,
  esNoAutorizado,
  conReintentos,
  mensajeDeError,
  type Area,
  type CambiosPendiente,
  type Estado,
  type Etiqueta,
  type OpcionesRedaccion,
  type Pendiente,
  type Perfil,
  type Proyecto,
  type Usuario,
} from "@/lib/api"
import { enlaceDePendiente, enlaceWhatsApp } from "@/lib/actividad"
import { abrirArchivo, PREFIJO_URL_ARCHIVO, tipoPorNombre, urlDeArchivo } from "@/lib/archivos"
import { comprimirImagen } from "@/lib/comprimir-imagen"
import type { Medio } from "@/lib/marcas-de-tiempo"
import { reproducir } from "@/lib/reproductor"
import type { Pestana } from "@/lib/seguimiento"
import { involucrados, organizacionDe, type Catalogo } from "@/lib/catalogo"
import { COLUMNAS, NADIE } from "@/lib/estados"

// Lo que el servidor guarda como imagen de la descripción; lo demás va a Archivos.
const TIPOS_DE_IMAGEN = ["image/png", "image/jpeg", "image/gif", "image/webp"]
const EditorDescripcion = lazy(() => import("@/components/editor-descripcion"))

// La descripción se guarda sola cuando se deja de escribir este tiempo.
const GUARDAR_DESPUES_MS = 800
// En el selector de área: dejarlo sin área.
const SIN_AREA = "sin-area"

const fechaLarga = new Intl.DateTimeFormat("es", { day: "numeric", month: "long", year: "numeric" })

type Props = {
  credenciales: string
  pendiente: Pendiente | null
  usuario: Usuario | null
  perfiles: Perfil[]
  catalogo: Catalogo
  etiquetas: Etiqueta[]
  areas: Area[]
  onCrearProyecto: (datos: { nombre: string; organizacion_id: string | null }) => Promise<Proyecto | null>
  onCrearEtiqueta: (nombre: string) => Promise<Etiqueta | null>
  onBorrarEtiqueta: (etiqueta: Etiqueta) => void
  onCambiar: (id: string, cambios: CambiosPendiente) => Promise<Pendiente | null>
  // Lo cambió algo que no pasa por onCambiar (marcar una casilla, por ejemplo): así quedó.
  onActualizado: (pendiente: Pendiente) => void
  onCantidadComentarios: (id: string, cantidad: number) => void
  onCantidadArchivos: (id: string, cantidad: number, videos: number) => void
  onPasar: (pendiente: Pendiente) => void
  // Abre otro pendiente (uno donde también está un archivo de este).
  onAbrirPendiente: (id: string) => void
  // Abre encima el pendiente de un enlace de la descripción («A partir de #12»): al cerrarlo se vuelve a este.
  onAbrirReferencia: (id: string) => void
  // Los pendientes que se ven, por número: «#277» en el chat enlaza al suyo.
  pendientesPorNumero: Map<number, Pendiente>
  // El pendiente que quedó debajo al abrir este desde un enlace, y cómo volver a él.
  debajo: Pendiente | null
  onVolver: () => void
  onAprobar: (id: string, aprueba: boolean) => void
  // Revisado y no aprobado: abre el diálogo para devolverlo a Haciendo.
  onRebotar: (pendiente: Pendiente) => void
  // Abre el diálogo para crear un pendiente nuevo a partir de este (botón junto a Rebotar y /nuevo en el chat).
  onDerivar: (pendiente: Pendiente) => void
  // Se creó un pendiente con una de sus observaciones (lo que se pidió en el chat después de Hecho).
  // También lo que crea una acción de /recomendar en el chat (desde: "recomendacion").
  onCreadoDesdeObservacion: (nuevo: Pendiente & { eligiendoTipo?: boolean }, original: Pendiente, desde?: "observacion" | "recomendacion") => void
  // Se le agregó una parte desde su sección de Partes.
  onParteCreada: (nueva: Pendiente & { eligiendoTipo?: boolean }) => void
  onOrdenarPartes: (padreId: string, ids: string[], esperas: boolean) => void
  // Les pide a compañeros que lo revisen (desde el chat).
  onPedirRevision: (id: string, revisores: string[], nota: string) => Promise<boolean>
  // Quien no puede cerrar su pedido aprobándolo (su responsable, o quien ya lo aprobó) lo da por revisado.
  onMarcarRevisado: (id: string) => void
  onBorrar: (pendiente: Pendiente) => void
  onCerrar: () => void
  onSalir: () => void
  // Cambia (>0) cuando hay que mostrar el chat con el campo listo para escribir (desde el recordatorio de evidencia).
  enfocarChat?: number
  // Siguiendo a alguien: la pestaña (chat o historial) que tiene abierta. Sin seguir a nadie, undefined.
  pestanaSeguida?: Pestana
  // La pestaña que se ve, para contarla en el seguimiento.
  onPestana?: (pestana: Pestana) => void
}

// Copia el enlace que abre este pendiente (?p=<id>), para pasarlo por WhatsApp o donde sea.
function CopiarEnlace({ id }: { id: string }) {
  const [copiado, setCopiado] = useState(false)
  useEffect(() => {
    if (!copiado) return
    const espera = window.setTimeout(() => setCopiado(false), 2000)
    return () => window.clearTimeout(espera)
  }, [copiado])
  return (
    <Button
      variant="ghost"
      size="xs"
      className="-my-1 -ml-2 text-muted-foreground"
      aria-label={copiado ? "Enlace copiado" : "Copiar enlace"}
      title="Copiar el enlace de este pendiente"
      onClick={() =>
        navigator.clipboard
          .writeText(enlaceDePendiente(id))
          .then(() => setCopiado(true))
          .catch(() => toast.error("No se pudo copiar el enlace"))
      }
    >
      {copiado ? <Check className="text-emerald-600 dark:text-emerald-400" /> : <Link2 />}
      {copiado ? "Copiado" : "Copiar enlace"}
    </Button>
  )
}

// Página de un pendiente al estilo Notion: propiedades arriba y la descripción con imágenes debajo;
// al costado (debajo en pantallas angostas), su chat y su historial.
export function DetallePendiente({ pendiente, onCerrar, ...props }: Props) {
  // Mientras el panel se cierra con su animación se sigue mostrando el último pendiente.
  const [mostrado, setMostrado] = useState(pendiente)
  if (pendiente && pendiente !== mostrado) setMostrado(pendiente)

  return (
    <Sheet open={pendiente !== null} onOpenChange={(abierto) => !abierto && onCerrar()}>
      <SheetContent
        className="gap-0 overflow-y-auto data-[side=right]:w-full data-[side=right]:sm:max-w-2xl lg:overflow-hidden data-[side=right]:lg:max-w-5xl"
        // Radix enfocaría el título y lo dejaría seleccionado; el foco va al panel y se escribe donde se haga clic (o al
        // chat, si se abrió para escribir ahí).
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          if (!props.enfocarChat) (event.currentTarget as HTMLElement).focus()
        }}
        // La barra de «Siguiendo a…» queda fuera del panel: tocarla no lo cierra.
        onPointerDownOutside={(event) => {
          if ((event.target as Element | null)?.closest?.("[data-seguimiento-barra]")) event.preventDefault()
        }}
      >
        {mostrado && <Contenido key={mostrado.id} pendiente={mostrado} {...props} />}
      </SheetContent>
    </Sheet>
  )
}

function Contenido({
  credenciales,
  pendiente,
  usuario,
  perfiles,
  catalogo,
  areas,
  etiquetas,
  onCrearProyecto,
  onCrearEtiqueta,
  onBorrarEtiqueta,
  onCambiar,
  onActualizado,
  onCantidadComentarios,
  onCantidadArchivos,
  onPasar,
  onAbrirPendiente,
  onAbrirReferencia,
  pendientesPorNumero,
  debajo,
  onVolver,
  onAprobar,
  onRebotar,
  onDerivar,
  onCreadoDesdeObservacion,
  onParteCreada,
  onOrdenarPartes,
  onPedirRevision,
  onMarcarRevisado,
  onBorrar,
  onSalir,
  enfocarChat = 0,
  pestanaSeguida,
  onPestana,
}: Omit<Props, "pendiente" | "onCerrar"> & { pendiente: Pendiente }) {
  const [pestana, setPestana] = useState<Pestana>(pestanaSeguida ?? "chat")
  const [seguida, setSeguida] = useState(pestanaSeguida)
  if (pestanaSeguida !== seguida) {
    setSeguida(pestanaSeguida)
    if (pestanaSeguida) setPestana(pestanaSeguida)
  }
  useEffect(() => onPestana?.(pestana), [pestana, onPestana])
  // Un pedido nuevo de escribir en el chat lo muestra aunque estuviera viendo el historial.
  const [pedidoDeChat, setPedidoDeChat] = useState(enfocarChat)
  if (enfocarChat !== pedidoDeChat) {
    setPedidoDeChat(enfocarChat)
    if (enfocarChat) setPestana("chat")
  }
  // `version` cambia cuando llega una descripción nueva de otra persona: el editor se vuelve a montar con ella.
  const [inicial, setInicial] = useState<{ bloques: unknown[] | undefined; version: number } | null>(null)
  const [guardando, setGuardando] = useState(false)
  const [guardado, setGuardado] = useState(false)
  const [aviso, setAviso] = useState("")
  // Los videos y audios del pendiente abierto (los avisa la lista de archivos), para las marcas de tiempo.
  const [mediosDe, setMediosDe] = useState<{ id: string; lista: Medio[] }>({ id: "", lista: [] })
  const [confirmarBorrado, setConfirmarBorrado] = useState(false)
  // Escribiendo la primera casilla de un pendiente que no tenía checklist.
  const [agregandoCasillas, setAgregandoCasillas] = useState(false)
  // Escribiendo la primera parte de un pendiente que no tenía.
  const [agregandoPartes, setAgregandoPartes] = useState(false)
  const porGuardar = useRef<DocumentoDescripcion | null>(null)
  const temporizador = useRef<number | undefined>(undefined)
  // La última descripción que se cargó o se guardó desde aquí, para saber si la del servidor es de otra persona.
  const descripcionConocida = useRef<string | null>(null)
  const seccionDescripcion = useRef<HTMLElement>(null)
  const id = pendiente.id

  const aplicarDescripcion = useCallback((descripcion: string | null) => {
    descripcionConocida.current = descripcion
    let bloques: unknown[] | undefined
    try {
      bloques = descripcion ? JSON.parse(descripcion) : undefined
    } catch {
      bloques = undefined
    }
    setInicial((actual) => ({ bloques, version: (actual?.version ?? 0) + 1 }))
  }, [])

  // Si el servidor no responde (un despliegue lo reinicia unos segundos), lo vuelve a pedir solo, cada vez más espaciado,
  // y el aviso se va en cuanto carga.
  useEffect(
    () =>
      conReintentos(
        () => api.detalle(credenciales, id),
        (detalle) => {
          setAviso("")
          aplicarDescripcion(detalle.descripcion)
        },
        (err) => (esNoAutorizado(err) ? onSalir() : setAviso(mensajeDeError(err)))
      ),
    [credenciales, id, onSalir, aplicarDescripcion]
  )

  // Si el pendiente cambió (otra persona lo editó y el tablero se puso al día), trae la descripción otra vez. Solo la
  // reemplaza si es distinta y aquí no se está escribiendo: nada sin guardar y el cursor fuera del editor (y de su /ia).
  const actualizadoVisto = useRef(pendiente.actualizado_en)
  useEffect(() => {
    if (actualizadoVisto.current === pendiente.actualizado_en) return
    actualizadoVisto.current = pendiente.actualizado_en
    const escribiendo = () =>
      porGuardar.current !== null ||
      Boolean(seccionDescripcion.current?.contains(document.activeElement) || document.activeElement?.closest("[data-ia-descripcion]"))
    if (escribiendo()) return
    let vigente = true
    api
      .detalle(credenciales, id)
      .then((detalle) => {
        if (vigente && detalle.descripcion !== descripcionConocida.current && !escribiendo()) aplicarDescripcion(detalle.descripcion)
      })
      .catch(() => {
        // La próxima vez que cambie se vuelve a intentar.
      })
    return () => {
      vigente = false
    }
  }, [credenciales, id, pendiente.actualizado_en, aplicarDescripcion])

  // Lo que me piden revisar (o me rebotan) mientras lo tengo abierto ya lo estoy viendo: se le avisa al servidor, que lo
  // marca leído al pedirlo. Al abrirlo, la primera carga ya lo hace.
  const yoPerfil = usuario?.perfil_id ?? null
  const sinLeer =
    yoPerfil !== null &&
    (pendiente.revisiones.some((r) => r.revisor_id === yoPerfil && !r.abierto_en) ||
      (pendiente.perfil_id === yoPerfil && pendiente.rebotado_en !== null && !pendiente.rebote_visto_en))
  const sinLeerVisto = useRef(sinLeer)
  useEffect(() => {
    if (sinLeer && !sinLeerVisto.current) api.detalle(credenciales, id).catch(() => {})
    sinLeerVisto.current = sinLeer
  }, [credenciales, id, sinLeer])

  const guardarDescripcion = useCallback(async () => {
    window.clearTimeout(temporizador.current)
    const documento = porGuardar.current
    if (!documento) return
    porGuardar.current = null
    setGuardando(true)
    const descripcion = JSON.stringify(documento)
    descripcionConocida.current = descripcion
    const actualizado = await onCambiar(id, { descripcion })
    setGuardando(false)
    setGuardado(Boolean(actualizado))
    setAviso(actualizado ? "" : "No se pudo guardar la descripción. Vuelve a intentarlo.")
  }, [id, onCambiar])

  // Al cerrar el panel o abrir otra tarjeta, lo que quedó sin guardar se guarda en ese momento.
  const guardarAlSalir = useRef(guardarDescripcion)
  useEffect(() => {
    guardarAlSalir.current = guardarDescripcion
  }, [guardarDescripcion])
  useEffect(() => () => void guardarAlSalir.current(), [])

  function alCambiarDescripcion(documento: DocumentoDescripcion) {
    porGuardar.current = documento
    setGuardado(false)
    window.clearTimeout(temporizador.current)
    temporizador.current = window.setTimeout(guardarDescripcion, GUARDAR_DESPUES_MS)
  }

  // Las imágenes quedan como imagen de la descripción (achicadas a WebP); lo demás se sube a Archivos y la línea lo enlaza.
  async function subirArchivo(archivo: File) {
    try {
      const url = TIPOS_DE_IMAGEN.includes(archivo.type)
        ? (await api.subirImagen(credenciales, id, await comprimirImagen(archivo))).url
        : urlDeArchivo((await api.archivos.subir(credenciales, id, archivo)).id)
      setAviso("")
      return url
    } catch (err) {
      if (esNoAutorizado(err)) onSalir()
      const mensaje = mensajeDeError(err)
      setAviso(mensaje)
      throw new Error(mensaje)
    }
  }

  function borrar() {
    // Lo que quedaba por guardar ya no hace falta: el pendiente desaparece.
    window.clearTimeout(temporizador.current)
    porGuardar.current = null
    onBorrar(pendiente)
  }

  function resolverUrl(url: string) {
    const conContrasena = url.startsWith("/api/pendientes/imagenes/") || url.startsWith(PREFIJO_URL_ARCHIVO)
    return conContrasena ? api.urlDeImagen(credenciales, url) : Promise.resolve(url)
  }

  // Lo que pide /ia en la descripción.
  async function redactarDescripcion(borrador: string, opciones?: OpcionesRedaccion) {
    try {
      return await api.ia.redactar(credenciales, id, "descripcion", borrador, opciones)
    } catch (err) {
      if (esNoAutorizado(err)) onSalir()
      throw err
    }
  }

  function abrirDeDescripcion(url: string, nombre: string) {
    if (url.startsWith(PREFIJO_URL_ARCHIVO)) {
      abrirArchivo(credenciales, { id: url.slice(PREFIJO_URL_ARCHIVO.length), nombre, tipo: tipoPorNombre(nombre) }).catch((err) => {
        if (esNoAutorizado(err)) onSalir()
        else setAviso(mensajeDeError(err))
      })
    } else if (/^https?:\/\//.test(url)) {
      window.open(url, "_blank", "noopener,noreferrer")
    }
  }

  function guardarTitulo(valor: string) {
    const limpio = valor.trim()
    if (limpio && limpio !== pendiente.texto) onCambiar(id, { texto: limpio })
  }

  const estadoGuardado = guardando ? "Guardando…" : guardado ? "Guardado" : ""
  const organizacion = organizacionDe(catalogo, pendiente.proyecto_id)
  const suArea = pendiente.area_id ? areas.find((area) => area.id === pendiente.area_id) : undefined
  const usaTipos = !suArea || suArea.tipos.length > 0
  const privado = organizacion !== null && !organizacion.compartida
  const perfilesPorId = new Map(perfiles.map((perfil) => [perfil.id, perfil]))
  const asignado = pendiente.perfil_id ? perfilesPorId.get(pendiente.perfil_id) : undefined
  const creador = pendiente.creado_por ? perfilesPorId.get(pendiente.creado_por) : undefined
  const proyecto = catalogo.proyectos.find((p) => p.id === pendiente.proyecto_id)
  const etiquetaProyecto = proyecto ? (organizacion ? `${organizacion.nombre} › ${proyecto.nombre}` : proyecto.nombre) : null
  // A quién se le puede pedir que lo revise: a cualquiera menos a uno mismo (lo privado solo lo ve su dueño).
  const yo = usuario?.perfil_id ?? null
  const revisores = privado ? [] : perfiles.filter((perfil) => perfil.id !== yo)
  // Me pidieron revisarlo y no puedo cerrarlo aprobándolo: lo doy por revisado.
  // Sus partes (las que se ven) y cuántas más tiene que no; un pendiente suelto puede dividirse o ser parte de otro.
  const visibles = [...pendientesPorNumero.values()]
  const partes = visibles.filter((p) => p.padre_id === id)
  const partesOcultas = Math.max(0, pendiente.partes_total - partes.length)
  const esPadre = partes.length > 0 || partesOcultas > 0
  const darPorRevisado =
    yo !== null && pendiente.revisiones.some((r) => r.revisor_id === yo) && (pendiente.perfil_id === yo || pendiente.aprobaciones.includes(yo))

  return (
    <div className="flex flex-col lg:h-full lg:flex-row">
      <div className="min-w-0 flex-1 lg:overflow-y-auto" data-seguir={`detalle:${pendiente.id}`}>
      <SheetHeader className="gap-1 pr-12 lg:pr-4">
        {debajo && (
          <Button
            variant="ghost"
            size="xs"
            className="-ml-2 self-start text-muted-foreground"
            title={`Volver a «${debajo.texto}»`}
            onClick={onVolver}
          >
            <ArrowLeft /> Volver a #{debajo.numero}
          </Button>
        )}
        <SheetTitle className="sr-only">{pendiente.texto}</SheetTitle>
        <Textarea
          aria-label="Título del pendiente"
          defaultValue={pendiente.texto}
          maxLength={500}
          rows={1}
          className="min-h-0 resize-none rounded-md border-none px-0 py-0 text-xl font-semibold shadow-none focus-visible:ring-0 md:text-xl dark:bg-transparent"
          onKeyDown={(event) => {
            // El título es una sola línea aunque se vea en varias.
            if (event.key === "Enter") {
              event.preventDefault()
              event.currentTarget.blur()
            }
          }}
          onBlur={(event) => guardarTitulo(event.currentTarget.value.replace(/\s+/g, " "))}
        />
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <SheetDescription>
            <span className="tabular-nums">#{pendiente.numero}</span> · Creado el {fechaLarga.format(new Date(pendiente.creado_en))}
            {creador && ` por ${creador.nombre}`}
            {estadoGuardado && ` · ${estadoGuardado}`}
          </SheetDescription>
          <CopiarEnlace id={id} />
        </div>
      </SheetHeader>

      <div className="flex flex-col gap-6 px-4 pb-6">
        <AvisoRebote pendiente={pendiente} por={pendiente.rebotado_por ? (perfilesPorId.get(pendiente.rebotado_por) ?? null) : null} />
        <dl className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-center sm:grid-cols-[6.5rem_minmax(0,1fr)] gap-x-3 gap-y-2 text-sm">
          <dt className="text-muted-foreground">Estado</dt>
          <dd className="flex flex-wrap items-center gap-2">
            <Select value={pendiente.estado} onValueChange={(valor) => onCambiar(id, { estado: valor as Estado })}>
              <SelectTrigger aria-label="Estado" size="sm" className="w-full sm:w-64">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {COLUMNAS.map((columna) => (
                  <SelectItem key={columna.id} value={columna.id}>
                    <span className="size-2 rounded-full" style={{ backgroundColor: columna.color }} /> {columna.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {/* Terminada una parte (el backend, por ejemplo), el mismo pendiente pasa a quien sigue. */}
            {pendiente.estado === "hecho" && (
              <Button variant="outline" size="sm" onClick={() => onPasar(pendiente)}>
                <Forward /> Pasar a otra persona
              </Button>
            )}
          </dd>

          {pendiente.estado === "hecho" && (
            <>
              <dt className="text-muted-foreground">Aprobación</dt>
              <dd>
                <Aprobacion
                  pendiente={pendiente}
                  perfilesPorId={perfilesPorId}
                  yo={usuario?.perfil_id ?? null}
                  onAprobar={(aprueba) => onAprobar(id, aprueba)}
                  onRebotar={() => onRebotar(pendiente)}
                  onDerivar={() => onDerivar(pendiente)}
                />
              </dd>
              {pendiente.revisiones.length > 0 && (
                <>
                  <dt className="text-muted-foreground">Revisión</dt>
                  <dd className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <ScanEye className="size-4 text-primary" aria-hidden />
                    {pendiente.revisiones.map((revision) => {
                      const revisor = perfilesPorId.get(revision.revisor_id)
                      return (
                        <span key={revision.revisor_id} className="flex items-center gap-1.5">
                          <PerfilAvatar perfil={revisor} size="xs" />
                          {revisor?.nombre ?? "Alguien"}
                          <span className="text-xs text-muted-foreground">{revision.abierto_en ? "lo abrió" : "sin abrir"}</span>
                        </span>
                      )
                    })}
                    {darPorRevisado && (
                      <Button variant="outline" size="xs" onClick={() => onMarcarRevisado(id)}>
                        <CheckCheck /> Ya lo revisé
                      </Button>
                    )}
                  </dd>
                </>
              )}
            </>
          )}

          {areas.length > 0 && (
            <>
              <dt className="text-muted-foreground">Área</dt>
              <dd>
                <Select value={pendiente.area_id ?? SIN_AREA} onValueChange={(valor) => onCambiar(id, { area_id: valor === SIN_AREA ? null : valor })}>
                  <SelectTrigger aria-label="Área del pendiente" size="sm" className="w-full sm:w-64">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {areas.map((area) => (
                      <SelectItem key={area.id} value={area.id}>
                        <span className="size-2 rounded-full" style={{ backgroundColor: area.color }} /> {area.nombre}
                      </SelectItem>
                    ))}
                    <SelectItem value={SIN_AREA}>
                      <span className="size-2 rounded-full border border-dashed border-muted-foreground" /> Sin área
                    </SelectItem>
                  </SelectContent>
                </Select>
              </dd>
            </>
          )}

          {/* Los tipos de su área; en una sin tipos no se ofrece (salvo que ya tenga uno). */}
          {(usaTipos || pendiente.tipo) && (
            <>
              <dt className="text-muted-foreground">Tipo</dt>
              <dd>
                <TipoSelect
                  etiqueta="Tipo del pendiente"
                  valor={pendiente.tipo}
                  areaId={pendiente.area_id}
                  onCambiar={(tipo) => onCambiar(id, { tipo })}
                  className="w-full sm:w-64"
                />
              </dd>
            </>
          )}

          <CamposUrgente pendiente={pendiente} onCambiar={(cambios) => onCambiar(id, cambios)} />

          {!pendiente.fecha && (
            <CamposDePlazo
              pendiente={pendiente}
              candidatos={visibles}
              onCambiar={(cambios) => onCambiar(id, cambios)}
              onAbrir={onAbrirReferencia}
            />
          )}

          <dt className="text-muted-foreground">Responsable</dt>
          <dd className="flex flex-wrap items-center gap-2">
            <Select
              value={pendiente.perfil_id ?? NADIE}
              onValueChange={(valor) => onCambiar(id, { perfil_id: valor === NADIE ? null : valor })}
            >
              <SelectTrigger aria-label="Responsable del pendiente" size="sm" className="w-full sm:w-64">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {involucrados(perfiles, organizacion, pendiente.perfil_id).map((perfil) => (
                  <SelectItem key={perfil.id} value={perfil.id}>
                    <PerfilAvatar perfil={perfil} size="sm" /> {perfil.nombre}
                  </SelectItem>
                ))}
                <SelectItem value={NADIE}>
                  <PerfilAvatar perfil={null} size="sm" /> Sin asignar
                </SelectItem>
              </SelectContent>
            </Select>
            {asignado && asignado.id !== usuario?.perfil_id && (
              <Button asChild variant="outline" size="sm" title={asignado.telefono ? undefined : `${asignado.nombre} no tiene teléfono guardado: elegirás el chat en WhatsApp`}>
                <a
                  href={enlaceWhatsApp({
                    perfil: asignado,
                    pendiente,
                    proyecto: etiquetaProyecto,
                    quien: usuario?.perfil_id ? usuario.nombre : null,
                  })}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <MessageCircle /> Avisar por WhatsApp
                </a>
              </Button>
            )}
          </dd>

          {!privado && perfiles.length > 0 && (
            <>
              <dt className="text-muted-foreground">Revisores</dt>
              <dd className="min-w-0">
                <RevisoresSelector
                  etiqueta="Revisores del pendiente"
                  personas={perfiles}
                  seleccionados={pendiente.revisores}
                  onCambiar={(ids) => onCambiar(id, { revisores: ids })}
                  className="h-8 w-full sm:w-64"
                />
              </dd>
            </>
          )}

          <dt className="text-muted-foreground">Proyecto</dt>
          <dd>
            <ProyectoCombobox
              etiqueta="Proyecto del pendiente"
              valor={pendiente.proyecto_id}
              onCambiar={(proyectoId) => onCambiar(id, { proyecto_id: proyectoId })}
              catalogo={catalogo}
              onCrear={onCrearProyecto}
              className="h-8 w-full sm:w-80"
            />
          </dd>

          <dt className="text-muted-foreground">Etiquetas</dt>
          <dd className="min-w-0">
            <EtiquetasSelector
              etiquetas={etiquetas}
              seleccionadas={pendiente.etiquetas}
              onCambiar={(ids) => onCambiar(id, { etiquetas: ids })}
              onCrear={onCrearEtiqueta}
              onBorrar={onBorrarEtiqueta}
              className="w-full sm:w-80"
            />
          </dd>

          {pendiente.padre_id ? (
            <>
              <dt className="text-muted-foreground">Parte de</dt>
              <dd className="min-w-0">
                <ParteDe
                  pendiente={pendiente}
                  candidatos={visibles}
                  onCambiar={(padreId) => onCambiar(id, { padre_id: padreId })}
                  onAbrir={onAbrirReferencia}
                />
              </dd>
            </>
          ) : (
            !esPadre &&
            !agregandoPartes &&
            !pendiente.fecha && (
              <>
                <dt className="text-muted-foreground">Partes</dt>
                <dd className="flex flex-wrap items-center gap-x-1">
                  <Button variant="ghost" size="sm" className="-ml-2 text-muted-foreground" onClick={() => setAgregandoPartes(true)}>
                    <ListTree /> Dividir en partes
                  </Button>
                  <ParteDe
                    pendiente={pendiente}
                    candidatos={visibles}
                    onCambiar={(padreId) => onCambiar(id, { padre_id: padreId })}
                    onAbrir={onAbrirReferencia}
                  />
                </dd>
              </>
            )
          )}

          {pendiente.casillas.length === 0 && !agregandoCasillas && (
            <>
              <dt className="text-muted-foreground">Checklist</dt>
              <dd>
                <Button variant="ghost" size="sm" className="-ml-2 text-muted-foreground" onClick={() => setAgregandoCasillas(true)}>
                  <ListChecks /> Agregar casillas
                </Button>
              </dd>
            </>
          )}

          <dt className="text-muted-foreground">Lo ve</dt>
          <dd className="flex items-center gap-1.5 text-sm [&_svg]:size-3.5 [&_svg]:text-muted-foreground">
            {privado ? (
              <>
                <Lock /> Solo tú: está en {organizacion.nombre}, que es privada
              </>
            ) : (
              <>
                <Users /> Todo el equipo
              </>
            )}
          </dd>

          <dt className="self-start pt-1.5 text-muted-foreground">Archivos</dt>
          <dd className="min-w-0">
            <ArchivosPendiente
              credenciales={credenciales}
              pendienteId={id}
              usuario={usuario}
              version={`${pendiente.actualizado_en}:${pendiente.num_comentarios}:${pendiente.num_archivos}`}
              onCantidad={(cantidad, videos) => onCantidadArchivos(id, cantidad, videos)}
              onMedios={(lista) => setMediosDe({ id, lista })}
              onAbrirPendiente={onAbrirPendiente}
              onSalir={onSalir}
            />
          </dd>
        </dl>

        <PartesPendiente
          credenciales={credenciales}
          padre={pendiente}
          partes={partes}
          ocultas={partesOcultas}
          sueltos={visibles.filter((p) => p.id !== id && !p.padre_id && p.estado !== "hecho" && puedeSerParte(p, visibles.some((otro) => otro.padre_id === p.id)))}
          onAgregarExistente={(parteId) => onCambiar(parteId, { padre_id: id })}
          perfiles={involucrados(perfiles, organizacion)}
          perfilesPorId={perfilesPorId}
          agregando={agregandoPartes}
          onAgregando={setAgregandoPartes}
          onAbrir={onAbrirReferencia}
          onCreada={onParteCreada}
          onOrdenar={(ids, esperas) => onOrdenarPartes(id, ids, esperas)}
          onCerrarPadre={() => onCambiar(id, { estado: "hecho" })}
          onSalir={onSalir}
        />

        <ChecklistPendiente
          credenciales={credenciales}
          pendiente={pendiente}
          agregando={agregandoCasillas}
          onAgregando={setAgregandoCasillas}
          onActualizado={onActualizado}
          onSalir={onSalir}
        />

        <Observaciones
          credenciales={credenciales}
          pendiente={pendiente}
          perfiles={perfiles}
          perfilesPorId={perfilesPorId}
          yo={usuario?.perfil_id ?? null}
          onCreado={onCreadoDesdeObservacion}
          onAbrirPendiente={onAbrirReferencia}
          onSalir={onSalir}
        />

        <section ref={seccionDescripcion} aria-label="Descripción" className="-mx-4 min-h-64 border-t pt-4">
          {inicial ? (
            <Suspense fallback={<p className="px-4 text-sm text-muted-foreground">Cargando editor…</p>}>
              <EditorDescripcion
                key={inicial.version}
                inicial={inicial.bloques as Parameters<typeof EditorDescripcion>[0]["inicial"]}
                oscuro={document.documentElement.classList.contains("dark")}
                onCambio={alCambiarDescripcion}
                subirArchivo={subirArchivo}
                resolverUrl={resolverUrl}
                abrirArchivo={abrirDeDescripcion}
                perfiles={perfiles}
                yo={usuario?.perfil_id ?? null}
                redactar={redactarDescripcion}
                medios={mediosDe.id === id ? mediosDe.lista : undefined}
                onReproducir={(medio, desde, hasta) => reproducir({ credenciales, archivo: medio, desde, hasta })}
                traerImagen={(url) => api.traerImagen(credenciales, url)}
                abrirPendiente={onAbrirReferencia}
              />
            </Suspense>
          ) : (
            !aviso && <p className="px-4 text-sm text-muted-foreground">Cargando…</p>
          )}
        </section>

        {aviso && (
          <p role="alert" className="text-sm text-destructive">
            {aviso}
          </p>
        )}

        <div className="flex items-center gap-2 border-t pt-4">
          {confirmarBorrado ? (
            <>
              <span className="text-sm text-muted-foreground">¿Borrar este pendiente y sus imágenes?</span>
              <Button size="sm" variant="destructive" onClick={borrar}>
                Sí, borrar
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setConfirmarBorrado(false)}>
                No
              </Button>
            </>
          ) : (
            <Button
              size="sm"
              variant="ghost"
              className="text-muted-foreground hover:text-destructive"
              onClick={() => setConfirmarBorrado(true)}
            >
              <Trash2 /> Borrar pendiente
            </Button>
          )}
        </div>
      </div>
      </div>

      <aside data-seguir={`chat:${pendiente.id}`} aria-label="Chat e historial" className="flex flex-col border-t lg:h-full lg:w-96 lg:shrink-0 lg:border-t-0 lg:border-l">
        <Tabs value={pestana} onValueChange={(valor) => setPestana(valor as Pestana)} className="flex min-h-0 flex-1 flex-col gap-0">
          <div className="flex h-14 shrink-0 items-center border-b px-4 lg:pr-12">
            <TabsList>
              <TabsTrigger value="chat" className="px-3">
                <MessageSquare /> Chat
                {pendiente.num_comentarios > 0 && <span className="text-xs tabular-nums text-muted-foreground">{pendiente.num_comentarios}</span>}
              </TabsTrigger>
              <TabsTrigger value="historial" className="px-3">
                <History /> Historial
              </TabsTrigger>
            </TabsList>
          </div>
          <TabsContent value="chat" className="flex min-h-0 flex-col">
            <ChatPendiente
              credenciales={credenciales}
              pendienteId={id}
              usuario={usuario}
              perfilesPorId={perfilesPorId}
              onCantidad={(cantidad) => onCantidadComentarios(id, cantidad)}
              onSalir={onSalir}
              enfocar={enfocarChat}
              numComentarios={pendiente.num_comentarios}
              referencias={{ porNumero: pendientesPorNumero, perfilesPorId, catalogo, onAbrir: onAbrirReferencia }}
              onDerivar={yo ? () => onDerivar(pendiente) : undefined}
              onCreado={(nuevo) => onCreadoDesdeObservacion(nuevo, pendiente, "recomendacion")}
              onActualizado={onActualizado}
              revision={
                yo
                  ? { pendiente, candidatos: revisores, onPedir: (elegidos, nota) => onPedirRevision(id, elegidos, nota) }
                  : undefined
              }
            />
          </TabsContent>
          <TabsContent value="historial" className="min-h-0 overflow-y-auto p-4">
            <HistorialPendiente
              credenciales={credenciales}
              pendienteId={id}
              version={`${pendiente.actualizado_en}:${pendiente.num_comentarios}:${pendiente.num_archivos}`}
              yo={usuario?.perfil_id ?? null}
              onSalir={onSalir}
            />
          </TabsContent>
        </Tabs>
      </aside>
    </div>
  )
}
