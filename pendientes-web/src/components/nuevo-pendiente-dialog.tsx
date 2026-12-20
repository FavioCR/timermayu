import { useEffect, useId, useRef, useState, type ClipboardEvent, type DragEvent, type FormEvent, type KeyboardEvent } from "react"
import { CalendarClock, FileText, LoaderCircle, Paperclip, PencilLine, Siren, Sparkles, UserRoundCheck, X } from "lucide-react"
import { cn } from "cn"
import { toast } from "sonner"

import { CrearConIa } from "@/components/crear-con-ia"
import { EtiquetasSelector } from "@/components/etiquetas-selector"
import { ImagenesAdjuntas, type ImagenAdjunta } from "@/components/imagenes-adjuntas"
import { PerfilAvatar } from "@/components/perfil-avatar"
import { ProyectoCombobox } from "@/components/proyecto-combobox"
import { RevisoresSelector } from "@/components/revisores-selector"
import { TipoSelect } from "@/components/tipo-select"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { diaCorto } from "@/lib/actividad"
import { api, esNoAutorizado, mensajeDeError, type Area, type Estado, type Etiqueta, type Pendiente, type Perfil, type Proyecto, type TipoTrabajo } from "@/lib/api"
import { tamanoLegible, traeArchivos } from "@/lib/archivos"
import { involucrados, organizacionDe, type Catalogo } from "@/lib/catalogo"
import { paraDescripcion } from "@/lib/comprimir-imagen"
import { COLUMNAS, NADIE } from "@/lib/estados"
import { descripcionDeTexto } from "@/lib/formato"
import { hoyEnElEquipo } from "@/lib/partes"
import { areaDePersona, separarTipo, tiposDelArea } from "@/lib/tipos"

export type ModoDeCrear = "mano" | "ia"

const MAX_IMAGENES = 10
const SIN_AREA = "sin-area"

// Lo que se lleva escrito. `undefined` es «no se tocó»: queda lo que sugiere el filtro o, en el tipo, lo que elija la IA.
type Borrador = {
  texto: string
  detalle: string
  tipo?: TipoTrabajo | null
  area?: string | null
  etiquetas?: string[]
  revisores: string[]
  fecha: string | null
  urgente: boolean
  imagenes: ImagenAdjunta[]
  archivos: File[]
}

const VACIO: Borrador = { texto: "", detalle: "", revisores: [], fecha: null, urgente: false, imagenes: [], archivos: [] }

// El texto del borrador aguanta una recarga de la pestaña; lo demás, mientras siga abierta.
const BORRADOR = "pendientes:borrador"
function leerBorrador(): Borrador {
  try {
    const guardado = JSON.parse(sessionStorage.getItem(BORRADOR) ?? "{}")
    return { ...VACIO, texto: String(guardado.texto ?? ""), detalle: String(guardado.detalle ?? "") }
  } catch {
    return VACIO
  }
}

const tieneAlgo = (borrador: Borrador) =>
  Boolean(borrador.texto.trim() || borrador.detalle.trim() || borrador.imagenes.length || borrador.archivos.length)

const enDias = (dias: number) => hoyEnElEquipo(Date.now() + dias * 24 * 60 * 60 * 1000)

// Los datos que se eligen van como botones del mismo alto; lo que falta, con el borde punteado.
const DATO = "h-9 w-auto max-w-full shrink-0 rounded-lg px-2.5 text-sm data-[size=default]:h-9 data-[size=sm]:h-9"
const SIN_ELEGIR = "border-dashed text-muted-foreground"

type Props = {
  abierto: boolean
  onAbiertoChange: (abierto: boolean) => void
  modo: ModoDeCrear
  onModo: (modo: ModoDeCrear) => void
  credenciales: string
  catalogo: Catalogo
  perfiles: Perfil[]
  areas: Area[]
  etiquetas: Etiqueta[]
  yoId: string | null
  // Proyecto, responsable y columna los recuerda el tablero (y los rellenan sus filtros).
  proyectoId: string | null
  onProyecto: (id: string | null) => void
  responsableId: string | null
  onResponsable: (id: string | null) => void
  columna: Estado
  onColumna: (estado: Estado) => void
  // Lo que se está filtrando: lo nuevo lo lleva, para no desaparecer al crearse.
  areaPorDefecto?: string | null
  tipoPorDefecto: TipoTrabajo | null
  etiquetasPorDefecto: string[]
  onCrearProyecto: (datos: { nombre: string; organizacion_id: string | null }) => Promise<Proyecto | null>
  onCrearEtiqueta: (nombre: string) => Promise<Etiqueta | null>
  onCreado: (pendiente: Pendiente & { eligiendoTipo?: boolean }) => void
  onCreadosConIa: (pendientes: Pendiente[]) => void
  onConfigurarIa: () => void
  onSalir: () => void
}

// Crear un pendiente: basta el título; los demás datos son botones debajo. Cerrar guarda el borrador, «Descartar» lo borra
// (con Deshacer) y «Crear otro» deja la ventana abierta con los mismos datos. En la otra pestaña, la IA los propone.
export function NuevoPendienteDialog(props: Props) {
  const { abierto, onAbiertoChange, modo, onModo } = props
  const [borrador, setBorrador] = useState(leerBorrador)
  const [recuperado, setRecuperado] = useState(() => tieneAlgo(borrador))
  const [creando, setCreando] = useState(false)
  // La pestaña de la IA se monta al abrirla y conserva lo suyo al volver a la otra.
  const [iaVista, setIaVista] = useState(false)
  if (abierto && modo === "ia" && !iaVista) setIaVista(true)
  if (!abierto && iaVista) setIaVista(false)

  const { texto, detalle } = borrador
  useEffect(() => {
    try {
      if (texto || detalle) sessionStorage.setItem(BORRADOR, JSON.stringify({ texto, detalle }))
      else sessionStorage.removeItem(BORRADOR)
    } catch {
      // Sin almacenamiento, el borrador dura lo que la pestaña.
    }
  }, [texto, detalle])

  function cambiarAbierto(siguiente: boolean) {
    // Mientras se crea no se cierra: lo escrito todavía puede hacer falta.
    if (creando) return
    if (!siguiente) setRecuperado(tieneAlgo(borrador))
    onAbiertoChange(siguiente)
  }

  function descartar() {
    const antes = borrador
    setBorrador(VACIO)
    setRecuperado(false)
    onAbiertoChange(false)
    if (tieneAlgo(antes))
      toast("Borrador descartado", {
        action: {
          label: "Deshacer",
          onClick: () => {
            setBorrador(antes)
            onAbiertoChange(true)
          },
        },
      })
  }

  return (
    <Dialog open={abierto} onOpenChange={cambiarAbierto}>
      <DialogContent
        showCloseButton={false}
        className={cn(
          // En el celular va pegada arriba, para que el teclado no la tape.
          "flex max-h-[calc(100svh-2rem)] flex-col gap-3 overflow-y-auto max-sm:top-2 max-sm:max-h-[calc(100svh-1rem)] max-sm:max-w-[calc(100%-1rem)] max-sm:translate-y-0",
          modo === "ia" ? "sm:max-w-3xl" : "sm:max-w-2xl"
        )}
      >
        <div className="flex items-center gap-2">
          <DialogTitle className="text-base font-semibold whitespace-nowrap">Crear pendiente</DialogTitle>
          <div role="group" aria-label="Cómo crearlo" className="ml-auto flex gap-1 rounded-lg bg-muted p-1">
            {(
              [
                { valor: "mano", nombre: "A mano", Icono: PencilLine },
                { valor: "ia", nombre: "Con IA", Icono: Sparkles },
              ] as const
            ).map(({ valor, nombre, Icono }) => (
              <Button
                key={valor}
                type="button"
                size="sm"
                variant="ghost"
                aria-pressed={modo === valor}
                disabled={creando}
                className={cn(modo === valor && "bg-background shadow-xs hover:bg-background")}
                onClick={() => onModo(valor)}
              >
                <Icono className="max-sm:hidden" /> {nombre}
              </Button>
            ))}
          </div>
          <DialogClose asChild>
            <Button type="button" variant="ghost" size="icon-sm" aria-label="Cerrar">
              <X />
            </Button>
          </DialogClose>
        </div>
        <DialogDescription className={cn(!(modo === "mano" && recuperado) && "sr-only")}>
          {modo === "ia"
            ? "Pega un texto o una captura y la IA lo convierte en pendientes."
            : recuperado
              ? "Seguimos con el borrador que dejaste."
              : "Solo el título es obligatorio."}
        </DialogDescription>
        <div hidden={modo !== "mano"}>
          <AMano {...props} borrador={borrador} onBorrador={setBorrador} creando={creando} onCreando={setCreando} onDescartar={descartar} onRecuperado={setRecuperado} />
        </div>
        {iaVista && (
          <div hidden={modo !== "ia"}>
            <CrearConIa
              credenciales={props.credenciales}
              catalogo={props.catalogo}
              perfiles={props.perfiles}
              etiquetas={props.etiquetas}
              proyectoPorDefecto={props.proyectoId}
              areaPorDefecto={props.areaPorDefecto}
              textoInicial={[texto, detalle].filter((parte) => parte.trim()).join("\n")}
              onCrearProyecto={props.onCrearProyecto}
              onCrearEtiqueta={props.onCrearEtiqueta}
              onCreados={(creados) => {
                // Lo escrito a mano ya es de esos pendientes: que no vuelva como borrador.
                setBorrador((actual) => ({ ...actual, texto: "", detalle: "" }))
                props.onCreadosConIa(creados)
              }}
              onConfigurar={props.onConfigurarIa}
              onCerrar={() => onAbiertoChange(false)}
              onSalir={props.onSalir}
            />
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

function AMano({
  abierto,
  onAbiertoChange,
  modo,
  credenciales,
  catalogo,
  perfiles,
  areas,
  etiquetas,
  yoId,
  proyectoId,
  onProyecto,
  responsableId,
  onResponsable,
  columna,
  onColumna,
  areaPorDefecto,
  tipoPorDefecto,
  etiquetasPorDefecto,
  onCrearProyecto,
  onCrearEtiqueta,
  onCreado,
  onSalir,
  borrador,
  onBorrador,
  creando,
  onCreando,
  onDescartar,
  onRecuperado,
}: Props & {
  borrador: Borrador
  onBorrador: (cambio: (actual: Borrador) => Borrador) => void
  creando: boolean
  onCreando: (creando: boolean) => void
  onDescartar: () => void
  onRecuperado: (recuperado: boolean) => void
}) {
  const ids = useId()
  const campoTitulo = useRef<HTMLTextAreaElement>(null)
  const campoArchivos = useRef<HTMLInputElement>(null)
  const siguienteImagen = useRef(0)
  const [crearOtro, setCrearOtro] = useState(false)
  const [error, setError] = useState("")
  const [faltaTitulo, setFaltaTitulo] = useState(false)
  const [encima, setEncima] = useState(false)
  const [fechaAbierta, setFechaAbierta] = useState(false)

  const cambiar = (cambios: Partial<Borrador>) => onBorrador((actual) => ({ ...actual, ...cambios }))

  const organizacion = organizacionDe(catalogo, proyectoId)
  const privada = organizacion !== null && !organizacion.compartida
  const personas = involucrados(perfiles, organizacion)
  const areaPedida = borrador.area !== undefined ? borrador.area : areaPorDefecto
  // Sin elegirla, el servidor pone la del responsable o la de quien lo crea.
  const area = areaPedida !== undefined ? areaPedida : (areaDePersona(areas, responsableId) ?? areaDePersona(areas, yoId))
  const tipos = tiposDelArea(areas, area)
  // «fix: el login falla» también sirve: el tipo sale del título.
  const separado = separarTipo(borrador.texto, tipos)
  const tipoElegido = borrador.tipo !== undefined ? borrador.tipo : (separado.tipo ?? tipoPorDefecto ?? undefined)
  const tipo = tipoElegido && !tipos.some((t) => t.clave === tipoElegido) ? undefined : tipoElegido
  // Alguien o una etiqueta que se borró mientras tanto no va.
  const etiquetasElegidas = (borrador.etiquetas ?? etiquetasPorDefecto).filter((id) => etiquetas.some((etiqueta) => etiqueta.id === id))
  const revisores = privada ? [] : borrador.revisores.filter((id) => perfiles.some((perfil) => perfil.id === id))
  const preparando = borrador.imagenes.some((imagen) => !imagen.archivo)

  async function adjuntar(lista: Iterable<File>) {
    setError("")
    const archivos = [...lista]
    const fotos = archivos.filter((archivo) => archivo.type.startsWith("image/"))
    const otros = archivos.filter((archivo) => !archivo.type.startsWith("image/"))
    const libres = Math.max(0, MAX_IMAGENES - borrador.imagenes.length)
    if (fotos.length > libres) setError(`Se pueden poner hasta ${MAX_IMAGENES} imágenes.`)
    const nuevas = fotos.slice(0, libres).map((archivo) => ({ archivo, clave: siguienteImagen.current++ }))
    onBorrador((actual) => ({
      ...actual,
      imagenes: [...actual.imagenes, ...nuevas.map(({ archivo, clave }) => ({ clave, nombre: archivo.name }))],
      archivos: [...actual.archivos, ...otros],
    }))
    await Promise.all(
      nuevas.map(async ({ archivo, clave }) => {
        const lista = await paraDescripcion(archivo)
        if (!lista) setError(`No se pudo abrir «${archivo.name}». Prueba con una captura en PNG o JPG.`)
        onBorrador((actual) => ({
          ...actual,
          imagenes: lista
            ? actual.imagenes.map((imagen) => (imagen.clave === clave ? { ...imagen, archivo: lista, url: URL.createObjectURL(lista) } : imagen))
            : actual.imagenes.filter((imagen) => imagen.clave !== clave),
        }))
      })
    )
  }

  // Una captura o un archivo pegado se adjunta; el texto se pega como siempre.
  function pegar(event: ClipboardEvent) {
    const pegados = [...event.clipboardData.files]
    if (!pegados.length) return
    event.preventDefault()
    adjuntar(pegados)
  }

  async function crear(event?: FormEvent) {
    event?.preventDefault()
    if (creando || preparando) return
    const titulo = (borrador.tipo === undefined ? separado.texto : borrador.texto).trim().replace(/\s+/g, " ")
    if (!titulo) {
      setFaltaTitulo(true)
      campoTitulo.current?.focus()
      return
    }
    onCreando(true)
    setError("")
    const texto = borrador.detalle.trim()
    let creado: (Pendiente & { eligiendoTipo?: boolean }) | null = null
    try {
      creado = await api.crear(credenciales, {
        texto: titulo,
        proyecto_id: proyectoId,
        ...(areaPedida !== undefined && { area_id: areaPedida }),
        estado: columna,
        // Sin tipo, la IA lo elige si está configurada.
        tipo,
        perfil_id: responsableId,
        etiquetas: etiquetasElegidas,
        revisores,
        ...(texto && { descripcion: descripcionDeTexto(texto) }),
        ...(borrador.fecha && { fecha_limite: borrador.fecha }),
        ...(borrador.urgente && { urgente: true }),
      })
      // Las imágenes van en la descripción y los demás archivos, en los del pendiente: los dos necesitan que ya exista.
      const { eligiendoTipo } = creado
      const subidas = []
      for (const { archivo } of borrador.imagenes) {
        if (archivo) subidas.push({ url: (await api.subirImagen(credenciales, creado.id, archivo)).url, nombre: archivo.name })
      }
      if (subidas.length) creado = { ...(await api.actualizar(credenciales, creado.id, { descripcion: descripcionDeTexto(texto, subidas) })), eligiendoTipo }
      for (const archivo of borrador.archivos) {
        await api.archivos.subir(credenciales, creado.id, archivo)
        creado = { ...creado, num_archivos: creado.num_archivos + 1 }
      }
    } catch (err) {
      if (esNoAutorizado(err)) onSalir()
      if (!creado) {
        setError(mensajeDeError(err))
        onCreando(false)
        return
      }
      // Ya existe: no se vuelve a ofrecer, para no crearlo dos veces.
      toast.error(`#${creado.numero} se creó, pero faltó subir algún adjunto`, { description: `${mensajeDeError(err)} Ábrelo y vuelve a adjuntarlo.`, duration: 15000 })
    }
    onCreando(false)
    onRecuperado(false)
    for (const { url } of borrador.imagenes) if (url) URL.revokeObjectURL(url)
    onCreado(creado)
    if (!crearOtro) {
      onBorrador(() => VACIO)
      onAbiertoChange(false)
      return
    }
    // El siguiente conserva área, tipo, etiquetas y revisores; la fecha y lo urgente eran de este.
    onBorrador((actual) => ({ ...actual, texto: "", detalle: "", fecha: null, urgente: false, imagenes: [], archivos: [] }))
    campoTitulo.current?.focus()
  }

  // ⌘+Enter (o Ctrl+Enter) crea desde cualquier campo.
  function teclas(event: KeyboardEvent) {
    if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey)) return
    event.preventDefault()
    crear()
  }

  return (
    <form
      onSubmit={crear}
      onKeyDown={teclas}
      noValidate
      className="flex flex-col gap-3"
      onDragOver={(event: DragEvent) => {
        if (!traeArchivos(event)) return
        event.preventDefault()
        setEncima(true)
      }}
      onDragLeave={(event: DragEvent<HTMLElement>) => !event.currentTarget.contains(event.relatedTarget as Node | null) && setEncima(false)}
      onDrop={(event: DragEvent) => {
        if (!traeArchivos(event)) return
        event.preventDefault()
        setEncima(false)
        adjuntar(event.dataTransfer.files)
      }}
    >
      <div className={cn("-mx-2 flex flex-col gap-1 rounded-lg border border-transparent px-2 py-1 transition-colors", encima && "border-dashed border-primary bg-primary/5")}>
        <textarea
          ref={campoTitulo}
          autoFocus={abierto && modo === "mano"}
          rows={1}
          maxLength={500}
          aria-label="Título"
          aria-required
          aria-invalid={faltaTitulo}
          aria-describedby={faltaTitulo ? `${ids}-falta` : undefined}
          placeholder="¿Qué falta hacer?"
          value={borrador.texto}
          onChange={(event) => {
            cambiar({ texto: event.target.value.replace(/\n/g, " ") })
            if (event.target.value.trim()) setFaltaTitulo(false)
          }}
          onPaste={pegar}
          onKeyDown={(event) => {
            // Enter crea, como antes en la barra (no mientras se compone un acento o un emoji).
            if (event.key !== "Enter" || event.metaKey || event.ctrlKey || event.nativeEvent.isComposing) return
            event.preventDefault()
            crear()
          }}
          className="field-sizing-content max-h-40 w-full resize-none bg-transparent text-xl leading-snug font-semibold tracking-tight outline-none placeholder:font-medium placeholder:text-muted-foreground/70"
        />
        {faltaTitulo && (
          <p id={`${ids}-falta`} role="alert" className="m-0 text-sm text-destructive">
            Escribe un título para crearlo.
          </p>
        )}
        <textarea
          rows={3}
          maxLength={20000}
          aria-label="Descripción"
          placeholder="Agrega detalles: qué pasa, dónde y cómo se sabe que está listo. También puedes pegar una captura."
          value={borrador.detalle}
          onChange={(event) => cambiar({ detalle: event.target.value })}
          onPaste={pegar}
          className="field-sizing-content max-h-72 min-h-20 w-full resize-none bg-transparent text-sm leading-relaxed outline-none placeholder:text-muted-foreground max-sm:text-base"
        />
      </div>

      {borrador.imagenes.length > 0 && (
        <ImagenesAdjuntas
          imagenes={borrador.imagenes}
          maximo={MAX_IMAGENES}
          etiqueta="Imágenes del pendiente"
          otra="Agregar otra imagen"
          vacio="Agregar imágenes"
          onElegir={adjuntar}
          onQuitar={(quitada) => onBorrador((actual) => ({ ...actual, imagenes: actual.imagenes.filter((imagen) => imagen.clave !== quitada.clave) }))}
        />
      )}
      {borrador.archivos.length > 0 && (
        <ul aria-label="Archivos del pendiente" className="m-0 flex list-none flex-wrap gap-2 p-0">
          {borrador.archivos.map((archivo, i) => (
            <li key={`${archivo.name}-${i}`} className="flex max-w-full items-center gap-2 rounded-md border bg-muted/50 py-1 pr-1 pl-2 text-sm">
              <FileText className="size-4 shrink-0 text-muted-foreground" />
              <span className="truncate">{archivo.name}</span>
              <span className="shrink-0 text-xs text-muted-foreground">{tamanoLegible(archivo.size)}</span>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={`Quitar ${archivo.name}`}
                onClick={() => cambiar({ archivos: borrador.archivos.filter((otro) => otro !== archivo) })}
              >
                <X />
              </Button>
            </li>
          ))}
        </ul>
      )}

      <div role="group" aria-label="Datos del pendiente" className="flex flex-wrap items-center gap-2">
        <ProyectoCombobox valor={proyectoId} onCambiar={onProyecto} catalogo={catalogo} onCrear={onCrearProyecto} className={cn(DATO, !proyectoId && SIN_ELEGIR)} />
        <Select value={responsableId ?? NADIE} onValueChange={(valor) => onResponsable(valor === NADIE ? null : valor)}>
          <SelectTrigger aria-label="Responsable" className={cn(DATO, !responsableId && SIN_ELEGIR)}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {personas.map((perfil) => (
              <SelectItem key={perfil.id} value={perfil.id}>
                <PerfilAvatar perfil={perfil} size="sm" /> {perfil.nombre}
              </SelectItem>
            ))}
            <SelectItem value={NADIE}>
              <PerfilAvatar perfil={null} size="sm" /> Sin asignar
            </SelectItem>
          </SelectContent>
        </Select>
        {yoId && responsableId !== yoId && personas.some((perfil) => perfil.id === yoId) && (
          <Button type="button" variant="ghost" className={cn(DATO, "-ml-1 text-primary")} onClick={() => onResponsable(yoId)}>
            <UserRoundCheck /> Asignármelo
          </Button>
        )}
        {areas.length > 0 && (
          <Select value={area ?? SIN_AREA} onValueChange={(valor) => cambiar({ area: valor === SIN_AREA ? null : valor })}>
            <SelectTrigger aria-label="Área" className={cn(DATO, !area && SIN_ELEGIR)}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {areas.map((opcion) => (
                <SelectItem key={opcion.id} value={opcion.id}>
                  <span className="size-2.5 rounded-full" style={{ backgroundColor: opcion.color }} /> {opcion.nombre}
                </SelectItem>
              ))}
              <SelectItem value={SIN_AREA}>
                <span className="size-2.5 rounded-full border border-dashed border-muted-foreground" /> Sin área
              </SelectItem>
            </SelectContent>
          </Select>
        )}
        {tipos.length > 0 && (
          <TipoSelect
            compacto
            valor={tipo ?? null}
            vacio={tipo === undefined ? "Tipo" : undefined}
            areaId={area}
            tipos={tipos}
            onCambiar={(nuevo) => cambiar({ tipo: nuevo, texto: separado.tipo ? separado.texto : borrador.texto })}
            className={cn(DATO, !tipo && SIN_ELEGIR)}
          />
        )}
        <Select value={columna} onValueChange={(valor) => onColumna(valor as Estado)}>
          <SelectTrigger aria-label="Columna" className={DATO}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {COLUMNAS.map((opcion) => (
              <SelectItem key={opcion.id} value={opcion.id}>
                <span className="size-2 rounded-full" style={{ backgroundColor: opcion.color }} /> {opcion.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {!privada && perfiles.length > 0 && (
          <RevisoresSelector
            personas={perfiles}
            seleccionados={revisores}
            onCambiar={(elegidos) => cambiar({ revisores: elegidos })}
            className={cn(DATO, !revisores.length && SIN_ELEGIR)}
          />
        )}
        <Popover open={fechaAbierta} onOpenChange={setFechaAbierta}>
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="outline"
              aria-label={borrador.fecha ? `Fecha límite: ${diaCorto(borrador.fecha)}` : "Fecha límite"}
              className={cn(DATO, "font-normal dark:bg-input/30", !borrador.fecha && SIN_ELEGIR)}
            >
              <CalendarClock className="text-muted-foreground" /> {borrador.fecha ? diaCorto(borrador.fecha) : "Fecha límite"}
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="flex w-60 flex-col gap-1 p-2">
            {[
              { nombre: "Hoy", dias: 0 },
              { nombre: "Mañana", dias: 1 },
              { nombre: "En una semana", dias: 7 },
            ].map(({ nombre, dias }) => (
              <Button
                key={dias}
                type="button"
                variant="ghost"
                size="sm"
                className="justify-between font-normal"
                onClick={() => {
                  cambiar({ fecha: enDias(dias) })
                  setFechaAbierta(false)
                }}
              >
                {nombre} <span className="text-xs text-muted-foreground">{diaCorto(enDias(dias))}</span>
              </Button>
            ))}
            <Input type="date" aria-label="Otra fecha" value={borrador.fecha ?? ""} onChange={(event) => cambiar({ fecha: event.target.value || null })} className="h-9" />
            {borrador.fecha && (
              <Button type="button" variant="ghost" size="sm" className="justify-start font-normal" onClick={() => cambiar({ fecha: null })}>
                <X /> Sin fecha límite
              </Button>
            )}
          </PopoverContent>
        </Popover>
        <Button
          type="button"
          variant="outline"
          aria-pressed={borrador.urgente}
          title="Le suena a su responsable cada hora, de 8:00 a 20:00, hasta que pase a Hecho"
          onClick={() => cambiar({ urgente: !borrador.urgente })}
          className={cn(
            DATO,
            "font-normal dark:bg-input/30",
            borrador.urgente ? "border-destructive bg-destructive/10 font-medium text-destructive hover:bg-destructive/15 hover:text-destructive dark:bg-destructive/15" : SIN_ELEGIR
          )}
        >
          <Siren /> Urgente
        </Button>
        <EtiquetasSelector
          etiquetas={etiquetas}
          seleccionadas={etiquetasElegidas}
          onCambiar={(elegidas) => cambiar({ etiquetas: elegidas })}
          onCrear={onCrearEtiqueta}
          className={cn("w-auto max-w-full", !etiquetasElegidas.length && "[&_button]:border-dashed")}
        />
      </div>

      {error && (
        <p role="alert" className="m-0 text-sm text-destructive">
          {error}
        </p>
      )}

      <DialogFooter className="flex-row flex-wrap items-center">
        <Button type="button" variant="ghost" className="text-muted-foreground" onClick={() => campoArchivos.current?.click()} disabled={creando}>
          <Paperclip /> Adjuntar
        </Button>
        <input
          ref={campoArchivos}
          type="file"
          multiple
          hidden
          aria-label="Elegir archivos"
          onChange={(event) => {
            if (event.target.files) adjuntar(event.target.files)
            event.target.value = ""
          }}
        />
        <label htmlFor={`${ids}-otro`} className="mr-auto flex h-9 items-center gap-2 text-sm text-muted-foreground" title="Al crearlo, la ventana sigue abierta con los mismos datos">
          <Checkbox id={`${ids}-otro`} checked={crearOtro} onCheckedChange={(marcado) => setCrearOtro(marcado === true)} /> Crear otro
        </label>
        <div className="flex gap-2 max-sm:w-full">
          <Button type="button" variant="ghost" onClick={onDescartar} disabled={creando}>
            {tieneAlgo(borrador) ? "Descartar" : "Cancelar"}
          </Button>
          <Button type="submit" disabled={creando || preparando} title="⌘ + Enter o Ctrl + Enter" className="max-sm:flex-1">
            {creando && <LoaderCircle className="animate-spin" />} {creando ? "Creando…" : "Crear pendiente"}
          </Button>
        </div>
      </DialogFooter>
    </form>
  )
}
