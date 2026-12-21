import {
  Fragment,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type SyntheticEvent,
} from "react"
import type { DragEndEvent, DragStartEvent } from "@dnd-kit/core"
import {
  Bell,
  BellRing,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ListTree,
  CircleCheck,
  Clapperboard,
  CornerDownRight,
  ClipboardList,
  Filter,
  Folder,
  BrainCircuit,
  CalendarCheck,
  LayoutGrid,
  Megaphone,
  Siren,
  FolderKanban,
  Forward,
  History,
  ImageIcon,
  Inbox,
  Info,
  Keyboard,
  Lock,
  LogOut,
  Mail,
  MessageSquare,
  MessageSquareWarning,
  MonitorDown,
  MousePointer2,
  NotebookPen,
  Plug,
  MoreVertical,
  Paperclip,
  Plus,
  RotateCw,
  ScanEye,
  Search,
  SearchX,
  Sparkles,
  Tag,
  Timer,
  Trash2,
  Type,
  UserPlus,
  Users,
  UsersRound,
  X,
} from "lucide-react"
import { cn } from "cn"
import { toast } from "sonner"

import { ActividadSheet } from "@/components/actividad-sheet"
import { AparienciaDialog } from "@/components/apariencia-dialog"
import { Aprobacion } from "@/components/aprobacion"
import { ARCHIVADOS_POR_VEZ, ArchivadosAlPie, SeparadorDeArchivados } from "@/components/archivados-al-pie"
import { BuscadorPendientes } from "@/components/buscador-pendientes"
import { ChatPendiente } from "@/components/chat-pendiente"
import { Reproductor } from "@/components/reproductor"
import { Cursores } from "@/components/cursores"
import { DetallePendiente } from "@/components/detalle-pendiente"
import { EstadoConexion } from "@/components/estado-conexion"
import { porNombre, PuntoEtiqueta } from "@/components/etiquetas-selector"
import { HechosAnteriores } from "@/components/hechos-anteriores"
import { InstalarDialog } from "@/components/instalar-dialog"
import { MemoriaDialog } from "@/components/memoria-dialog"
import { AreasDialog } from "@/components/areas-dialog"
import { AnunciosDialog, AnunciosFijados, AnunciosSinLeer } from "@/components/anuncios"
import { BarraBuzon } from "@/components/barra-buzon"
import { BuzonDialog } from "@/components/buzon"
import { CasillasDeTarjeta, ChecklistsDeManana } from "@/components/checklist-pendiente"
import { MarcasDeTarjeta } from "@/components/urgente"
import { AvanceDeTarjeta } from "@/components/partes-pendiente"
import { AvataresDePersonas, Contador, FilaDeFiltros, Filtro, MenuDeAreas, PestanasDeOrganizacion, Pildora } from "@/components/filtros"
import { Funcionalidades } from "@/components/funcionalidades"
import { ZonaHacerParte } from "@/components/hacer-parte"
import { PartesDeTarjeta } from "@/components/partes-tarjeta"
import { PlazoDeTarjeta } from "@/components/plazos"
import { ChecklistsDialog } from "@/components/checklists-dialog"
import { useAnuncios } from "@/lib/anuncios"
import { useBarraBuzon, useBuzon } from "@/lib/buzon"
import { McpDialog } from "@/components/mcp-dialog"
import { NuevaTarjeta, type DatosNuevaTarjeta } from "@/components/nueva-tarjeta"
import { IlustracionColumna } from "@/components/ilustraciones"
import { InvolucradosMenu } from "@/components/involucrados-menu"
import {
  KanbanBoard,
  KanbanCard,
  KanbanCards,
  KanbanHeader,
  KanbanProvider,
} from "@/components/kibo-ui/kanban"
import { MisPendientes } from "@/components/mis-pendientes"
import { Notificaciones } from "@/components/notificaciones"
import { Equipo } from "@/components/equipo"
import { Siguiendo } from "@/components/siguiendo"
import { PasarDialog } from "@/components/pasar-dialog"
import { PorRevisar } from "@/components/por-revisar"
import { AvisoRebote, RebotarDialog } from "@/components/rebotar-dialog"
import { DerivarDialog, type Derivado } from "@/components/derivar-dialog"
import { PerfilAvatar } from "@/components/perfil-avatar"
import { RecordatorioEvidencia, type Recordatorio } from "@/components/recordatorio-evidencia"
import type { ModoDeCrear } from "@/components/nuevo-pendiente-dialog"
import type { CambiosPerfil } from "@/components/perfiles-dialog"
import { ProyectosDialog } from "@/components/proyectos-dialog"
import { InsigniaEligiendo, InsigniaTipo } from "@/components/tipo-select"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator } from "@/components/ui/command"
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Switch } from "@/components/ui/switch"
import {
  api,
  crearCredenciales,
  esNoAutorizado,
  esSinConexion,
  mensajeDeError,
  partesDe,
  type Area,
  type CambiosPendiente,
  type Estado,
  type Etiqueta,
  type Organizacion,
  type Pendiente,
  type TipoDeArea,
  type Perfil,
  type SinLeer,
  type Usuario,
} from "@/lib/api"
import { enlaceDePendiente, enlaceWhatsApp, unirNombres } from "@/lib/actividad"
import { descripcionDeTexto } from "@/lib/formato"
import { APARIENCIA_NORMAL, aplicarApariencia } from "@/lib/apariencia"
import { coincide } from "@/lib/buscar"
import { agrupar, conOrganizacion, conProyecto, involucrados, organizacionDe, organizacionPrincipal, SIN_ORGANIZACION, sinProyectoDe, type Catalogo } from "@/lib/catalogo"
import { conectarCambios, revisarConexion, useCambios } from "@/lib/cambios"
import { diaCortoDeChecklist, mananaEnElEquipo, useChecklists } from "@/lib/checklists"
import { COLUMNAS, NADIE } from "@/lib/estados"
import { instalar, useInstalacion } from "@/lib/instalar"
import { colisionConZonas, padreDeZona, puedeSerParte } from "@/lib/hacer-parte"
import type { Avance } from "@/lib/partes"
import { usePresencia } from "@/lib/presencia"
import {
  cambiarVerCursores,
  describirLugar,
  esSeccion,
  lugaresActuales,
  useCompartirSeguimiento,
  useLugares,
  useVerCursores,
  vigilarLugares,
  type Lugar,
  type Pestana,
} from "@/lib/seguimiento"
import { AreasDeTipos, areaDePersona, separarTipo, tipoDe, tiposDelArea, todosLosTipos } from "@/lib/tipos"

const PerfilesDialog = lazy(() => import("@/components/perfiles-dialog").then((modulo) => ({ default: modulo.PerfilesDialog })))
const IaDialog = lazy(() => import("@/components/ia-dialog").then((modulo) => ({ default: modulo.IaDialog })))
const NuevoPendienteDialog = lazy(() => import("@/components/nuevo-pendiente-dialog").then((modulo) => ({ default: modulo.NuevoPendienteDialog })))

// Los hechos de hace más de 2 días se archivan: quedan ocultos al final de Hecho hasta que se piden.
const ARCHIVAR_MS = 2 * 24 * 60 * 60 * 1000
// Filtro por tipo: "tipo:fix". Por etiqueta: su id.
const PREFIJO_TIPO = "tipo:"

const ICONOS: Record<Estado, typeof Inbox> = { pendiente: Inbox, haciendo: RotateCw, hecho: CircleCheck }

const VACIO: Record<Estado, string> = {
  pendiente: "Agrega una tarea o arrastra una tarjeta a esta columna.",
  haciendo: "Arrastra una tarjeta o crea una nueva tarea para empezar.",
  hecho: "Aquí se ve lo terminado; a los 2 días se archiva.",
}

const fecha = new Intl.DateTimeFormat("es", { day: "numeric", month: "short" })

// Kibo UI necesita name y column en cada tarjeta.
type Tarjeta = Pendiente & { name: string; column: string }

// Cuánto después de pasar algo a Hecho se revisa si dejó la evidencia en el chat.
const ESPERA_EVIDENCIA_MS = 2000

// Marca o desmarca uno en una lista de elegidos.
const alternar = (lista: string[], id: string) => (lista.includes(id) ? lista.filter((otro) => otro !== id) : [...lista, id])

const aTarjeta = (pendiente: Pendiente): Tarjeta => ({ ...pendiente, name: pendiente.texto, column: pendiente.estado })

// Hecho va de lo último terminado a lo más viejo; lo que recién entra (todavía sin fecha), arriba. En las demás columnas
// lo rebotado va primero; el resto queda en su orden.
const porHechoReciente = (a: Tarjeta, b: Tarjeta) => (b.hecho_en ?? "\uffff").localeCompare(a.hecho_en ?? "\uffff")
// Lo urgente va antes que todo; después, lo rebotado.
const primeroRebotados = (a: Tarjeta, b: Tarjeta) =>
  Number(b.urgente_en !== null) - Number(a.urgente_en !== null) || Number(b.rebotado_en !== null) - Number(a.rebotado_en !== null)
function enSuOrden(tarjetas: Tarjeta[]) {
  const columnas = new Map<string, Tarjeta[]>()
  for (const tarjeta of tarjetas) columnas.set(tarjeta.column, [...(columnas.get(tarjeta.column) ?? []), tarjeta])
  for (const [columna, lista] of columnas) lista.sort(columna === "hecho" ? porHechoReciente : primeroRebotados)
  const usadas = new Map<string, number>()
  return tarjetas.map((tarjeta) => {
    const i = usadas.get(tarjeta.column) ?? 0
    usadas.set(tarjeta.column, i + 1)
    return columnas.get(tarjeta.column)![i]
  })
}

// Al volver a Hecho deja de estar rebotado (el servidor hace lo mismo).
const SIN_REBOTE = { rebotado_en: null, rebotado_por: null, rebote_nota: null, rebote_visto_en: null } satisfies Partial<Pendiente>

const firmaDelOrden = (tarjetas: Tarjeta[]) => tarjetas.map((tarjeta) => `${tarjeta.id}:${tarjeta.column}`).join(",")

// Con un filtro activo el tablero solo ve una parte: su nuevo orden se acomoda en los mismos lugares de la lista completa.
function mezclar(todas: Tarjeta[], visibles: Tarjeta[]) {
  const ids = new Set(visibles.map((tarjeta) => tarjeta.id))
  let i = 0
  return todas.map((tarjeta) => (ids.has(tarjeta.id) ? visibles[i++] : tarjeta))
}

function contar<T>(items: T[], clave: (item: T) => string | null) {
  const conteo = new Map<string, number>()
  for (const item of items) {
    const valor = clave(item)
    if (valor) conteo.set(valor, (conteo.get(valor) ?? 0) + 1)
  }
  return conteo
}

const AVISO_EQUIPO = "pendientes.aviso-equipo-cerrado"

function avisoEquipoCerrado() {
  try {
    return localStorage.getItem(AVISO_EQUIPO) === "1"
  } catch {
    return false
  }
}

// Filtros y campos del formulario de la última visita, para encontrarlos igual al volver.
const SELECCIONES = "pendientes.selecciones"
// En el filtro de áreas: ver todas, o lo que no tiene área.
const TODAS_LAS_AREAS = "todas"
const SIN_AREA = "sin-area"

type Selecciones = {
  // Los filtros admiten varios a la vez; vacío es «todos». Áreas: sus ids o SIN_AREA; null: todavía no se eligió (se
  // ve la de quien entró).
  areas: string[] | null
  organizaciones: string[]
  proyectos: string[]
  perfiles: string[]
  proyectoNuevo: string | null
  responsableNuevo: string
  // Organizaciones y proyectos comprimidos en una sola línea "Organización › Proyecto".
  compacto: boolean
  // Tipo ("tipo:fix") o etiqueta (su id) por la que se filtra.
  marca: string | null
  vista: Vista
  // En las columnas, cada funcionalidad con sus partes dentro de su tarjeta; si no, cada parte con la suya.
  agrupado: boolean
}

// Las columnas de siempre o las funcionalidades (los pendientes con partes) con su avance.
type Vista = "tablero" | "funcionalidades"

function leerSelecciones(): Selecciones {
  let guardadas: Record<string, unknown> = {}
  try {
    guardadas = JSON.parse(localStorage.getItem(SELECCIONES) ?? "{}") ?? {}
  } catch {
    // Sin almacenamiento o con algo ilegible se empieza sin filtros.
  }
  const texto = (valor: unknown) => (typeof valor === "string" ? valor : null)
  // Antes cada filtro guardaba uno solo («area», «organizacion»…): se leen como una lista de uno.
  const lista = (valor: unknown, antes: unknown) =>
    Array.isArray(valor) ? valor.filter((id): id is string => typeof id === "string") : typeof antes === "string" ? [antes] : []
  return {
    areas: Array.isArray(guardadas.areas)
      ? lista(guardadas.areas, null)
      : guardadas.area === TODAS_LAS_AREAS
        ? []
        : typeof guardadas.area === "string"
          ? [guardadas.area]
          : null,
    organizaciones: lista(guardadas.organizaciones, guardadas.organizacion),
    proyectos: lista(guardadas.proyectos, guardadas.proyecto),
    perfiles: lista(guardadas.perfiles, guardadas.perfil),
    proyectoNuevo: texto(guardadas.proyectoNuevo),
    responsableNuevo: texto(guardadas.responsableNuevo) ?? NADIE,
    compacto: guardadas.compacto === true,
    marca: texto(guardadas.marca),
    vista: guardadas.vista === "funcionalidades" ? "funcionalidades" : "tablero",
    agrupado: guardadas.agrupado !== false,
  }
}

type Ventana =
  | "proyectos"
  | "perfiles"
  | "actividad"
  | "ia"
  | "crear"
  | "instalar"
  | "mcp"
  | "apariencia"
  | "mis-pendientes"
  | "por-revisar"
  | "avisos"
  | "memoria"
  | "areas"
  | "anuncios"
  | "checklists"
  | "buzon"
  | "buscar"

// Tocar un botón dentro de la tarjeta no debe empezar a arrastrarla.
const detener = (event: SyntheticEvent) => event.stopPropagation()
const noArrastrar = { onMouseDown: detener, onTouchStart: detener, onKeyDown: detener }

// Un clic en la tarjeta abre su detalle, salvo que caiga en uno de sus botones o en un menú abierto desde ella.
const esClicEnLaTarjeta = (event: MouseEvent<HTMLElement>) =>
  event.currentTarget.contains(event.target as Node) && !(event.target as HTMLElement).closest("button, a, input")

// Lo que dice la campana de una tarjeta.
function descripcionAviso({ avisos, menciones }: SinLeer) {
  const total = avisos === 1 ? "1 aviso sin leer" : `${avisos} avisos sin leer`
  return menciones > 0 ? `Te mencionaron · ${total}` : total
}

// Filtro por tipo de trabajo o etiqueta: un botón como el de las organizaciones que abre la lista encima del tablero.
function FiltroMarca({
  valor,
  onCambiar,
  tipos,
  etiquetas,
  porTipo,
  porEtiqueta,
  total,
}: {
  valor: string | null
  onCambiar: (valor: string | null) => void
  tipos: TipoDeArea[]
  etiquetas: Etiqueta[]
  porTipo: Map<string | null, number>
  porEtiqueta: Map<string, number>
  total: number
}) {
  const [abierto, setAbierto] = useState(false)
  const tipo = valor?.startsWith(PREFIJO_TIPO) ? tipos.find((t) => `${PREFIJO_TIPO}${t.clave}` === valor) : undefined
  const etiqueta = valor && !tipo ? etiquetas.find((e) => e.id === valor) : undefined

  function elegir(nuevo: string | null) {
    onCambiar(nuevo === valor ? null : nuevo)
    setAbierto(false)
  }

  const marca = (activo: boolean) => <Check className={cn("size-4", activo ? "opacity-100" : "opacity-0")} />

  return (
    <Popover open={abierto} onOpenChange={setAbierto}>
      <PopoverTrigger asChild>
        <Filtro activo={valor !== null} aria-pressed={undefined} aria-label="Filtrar por tipo o etiqueta">
          {tipo ? (
            <>
              <span className="size-2.5 rounded-full" style={{ backgroundColor: tipo.color }} />
              <span className="font-mono">{tipo.clave}</span>
              <Contador valor={porTipo.get(tipo.clave) ?? 0} />
            </>
          ) : etiqueta ? (
            <>
              <PuntoEtiqueta etiqueta={etiqueta} className="size-2.5" /> {etiqueta.nombre}
              <Contador valor={porEtiqueta.get(etiqueta.id) ?? 0} />
            </>
          ) : (
            <>
              <Tag /> Tipos y etiquetas
            </>
          )}
          <ChevronDown className="text-muted-foreground" />
        </Filtro>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 p-0">
        <Command>
          <CommandInput placeholder="Buscar tipo o etiqueta…" />
          <CommandList className="max-h-80">
            <CommandEmpty>Nada con ese nombre.</CommandEmpty>
            <CommandGroup>
              <CommandItem value="todos los tipos y etiquetas" onSelect={() => elegir(null)}>
                {marca(valor === null)}
                <Tag className="text-muted-foreground" /> Todos
                <span className="ml-auto text-xs tabular-nums text-muted-foreground">{total}</span>
              </CommandItem>
            </CommandGroup>
            {tipos.length > 0 && (
              <>
                <CommandSeparator />
                <CommandGroup heading="Tipo">
                  {tipos.map((t) => {
                    const clave = `${PREFIJO_TIPO}${t.clave}`
                    return (
                      <CommandItem key={clave} value={clave} keywords={[t.clave, t.descripcion ?? ""]} onSelect={() => elegir(clave)}>
                        {marca(valor === clave)}
                        <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: t.color }} />
                        <span className="font-mono">{t.clave}</span>
                        <span className="truncate text-muted-foreground">{t.descripcion}</span>
                        <span className="ml-auto text-xs tabular-nums text-muted-foreground">{porTipo.get(t.clave) ?? 0}</span>
                      </CommandItem>
                    )
                  })}
                </CommandGroup>
              </>
            )}
            {etiquetas.length > 0 && (
              <>
                <CommandSeparator />
                <CommandGroup heading="Etiqueta">
                  {etiquetas.map((e) => (
                    <CommandItem key={e.id} value={e.id} keywords={[e.nombre]} onSelect={() => elegir(e.id)}>
                      {marca(valor === e.id)}
                      <PuntoEtiqueta etiqueta={e} />
                      <span className="truncate">{e.nombre}</span>
                      <span className="ml-auto text-xs tabular-nums text-muted-foreground">{porEtiqueta.get(e.id) ?? 0}</span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              </>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}

export function Tablero({
  credenciales,
  onCredenciales,
  onSalir,
}: {
  credenciales: string
  onCredenciales: (credenciales: string) => void
  onSalir: () => void
}) {
  const [tarjetas, setTarjetas] = useState<Tarjeta[]>([])
  const [perfiles, setPerfiles] = useState<Perfil[]>([])
  const [catalogo, setCatalogo] = useState<Catalogo>({ organizaciones: [], proyectos: [] })
  const [etiquetas, setEtiquetas] = useState<Etiqueta[]>([])
  // Pendientes recién creados sin tipo a los que la IA les está eligiendo uno.
  const [eligiendoTipo, setEligiendoTipo] = useState<ReadonlySet<string>>(() => new Set())
  // Desde cuándo un hecho está archivado; se pone al día con cada recarga.
  const [ahora, setAhora] = useState(() => Date.now())
  // Cuántos hechos archivados se ven al final de Hecho (0: ninguno, solo el botón para mostrarlos).
  const [archivadosMostrados, setArchivadosMostrados] = useState(0)
  const mostrarMasArchivados = useCallback(() => setArchivadosMostrados((actuales) => actuales + ARCHIVADOS_POR_VEZ), [])
  const [usuario, setUsuario] = useState<Usuario | null>(null)
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState("")
  const [guardadas] = useState(leerSelecciones)
  const [areas, setAreas] = useState<Area[]>([])
  const [filtroAreas, setFiltroAreas] = useState(guardadas.areas)
  const [filtroOrganizaciones, setFiltroOrganizaciones] = useState(guardadas.organizaciones)
  const [filtroProyectos, setFiltroProyectos] = useState(guardadas.proyectos)
  const [filtroPerfiles, setFiltroPerfiles] = useState(guardadas.perfiles)
  const [filtroMarca, setFiltroMarca] = useState(guardadas.marca)
  // La funcionalidad que se ve (?f=<id>, para compartirla); sin ninguna, la lista.
  const [funcionalidad, setFuncionalidad] = useState(() => new URLSearchParams(window.location.search).get("f"))
  const [vista, setVista] = useState<Vista>(funcionalidad ? "funcionalidades" : guardadas.vista)
  const [agrupado, setAgrupado] = useState(guardadas.agrupado)
  // Ver solo lo urgente sin cumplir.
  const [soloUrgentes, setSoloUrgentes] = useState(false)
  const [modoDeCrear, setModoDeCrear] = useState<ModoDeCrear>("mano")
  // Lo recién creado se resalta unos segundos, para ver dónde quedó.
  const [recienCreados, setRecienCreados] = useState<ReadonlySet<string>>(() => new Set())
  const [proyectoId, setProyectoId] = useState(guardadas.proyectoNuevo)
  const [responsable, setResponsable] = useState(guardadas.responsableNuevo)
  const [compacto, setCompacto] = useState(guardadas.compacto)
  // Columna donde cae lo que se agrega; se elige desde el menú de cada columna.
  const [destino, setDestino] = useState<Estado>("pendiente")
  // Un enlace con ?p=<id> (el de WhatsApp, por ejemplo) abre ese pendiente.
  const [abierto, setAbierto] = useState(() => new URLSearchParams(window.location.search).get("p"))
  // ?anuncios (el enlace de los correos) abre los anuncios.
  const [ventana, setVentana] = useState<Ventana | null>(() => {
    const parametros = new URLSearchParams(window.location.search)
    return parametros.has("buzon") ? "buzon" : parametros.has("anuncios") ? "anuncios" : null
  })
  // La conversación que se ve en el buzón (?buzon=<id> la abre, por ejemplo desde el correo).
  const [conversacionElegida, setConversacionElegida] = useState<string | null>(() => new URLSearchParams(window.location.search).get("buzon") || null)
  const instalacion = useInstalacion()
  // Abierta una vez, Perfiles queda montada para que se cierre con su animación.
  const [perfilesAbiertos, setPerfilesAbiertos] = useState(false)
  if (ventana === "perfiles" && !perfilesAbiertos) setPerfilesAbiertos(true)
  // Igual con los de la IA, que se cargan aparte.
  const [iaAbierta, setIaAbierta] = useState(false)
  if (ventana === "ia" && !iaAbierta) setIaAbierta(true)
  const [crearAbierto, setCrearAbierto] = useState(false)
  if (ventana === "crear" && !crearAbierto) setCrearAbierto(true)
  // Al configurar la IA desde "Con IA", al guardar se vuelve ahí.
  const volverACrear = useRef(false)
  const [hechosAbiertos, setHechosAbiertos] = useState(false)
  const [busquedaHechos, setBusquedaHechos] = useState("")
  // Lo escrito en el buscador de cada columna.
  const [busquedas, setBusquedas] = useState<Partial<Record<string, string>>>({})
  // La tarjeta que se arrastra: el buscador no la esconde aunque pase a una columna donde no coincide.
  const [arrastrada, setArrastrada] = useState<string | null>(null)
  // Los pendientes con avisos sin leer de quien entró, para la campana de su tarjeta.
  const [sinLeer, setSinLeer] = useState<Map<string, SinLeer>>(() => new Map())
  // El pendiente hecho que se está pasando a otra persona.
  const [pasando, setPasando] = useState<Pendiente | null>(null)
  const [rebotando, setRebotando] = useState<Pendiente | null>(null)
  const [derivando, setDerivando] = useState<Pendiente | null>(null)
  const [recordatorio, setRecordatorio] = useState<Recordatorio | null>(null)
  // Abrir un pendiente con el campo del chat listo para escribir (`vez` cambia con cada pedido).
  const [chatEnfocado, setChatEnfocado] = useState<{ id: string; vez: number } | null>(null)
  const esperasEvidencia = useRef(new Set<number>())
  const [confirmarLimpieza, setConfirmarLimpieza] = useState(false)
  const [sinAvisoEquipo, setSinAvisoEquipo] = useState(avisoEquipoCerrado)
  const ultimas = useRef<Tarjeta[]>([])
  const ordenAlEmpezar = useRef("")
  const columnasAlEmpezar = useRef(new Map<string, string>())
  // El tablero como estaba, para dejarlo igual si lo arrastrado se suelta en una funcionalidad.
  const tarjetasAlEmpezar = useRef<Tarjeta[]>([])
  const [colision] = useState(colisionConZonas)
  const arrastrando = useRef(false)
  // Llegó un cambio de otra persona mientras se arrastraba: se recarga al soltar.
  const recargarAlSoltar = useRef(false)
  const recargaPendiente = useRef<number | undefined>(undefined)
  const esperaResaltado = useRef<number | undefined>(undefined)
  // Lo que toca hacer cuando el menú de una columna termina de cerrarse (en vez de devolver el foco a su botón).
  const alCerrarMenu = useRef<(() => void) | null>(null)

  useEffect(() => {
    ultimas.current = tarjetas
  }, [tarjetas])

  useEffect(() => {
    const esperas = esperasEvidencia.current
    return () => esperas.forEach((espera) => window.clearTimeout(espera))
  }, [])

  useEffect(() => {
    const selecciones: Selecciones = {
      areas: filtroAreas,
      organizaciones: filtroOrganizaciones,
      proyectos: filtroProyectos,
      perfiles: filtroPerfiles,
      proyectoNuevo: proyectoId === SIN_ORGANIZACION ? null : proyectoId,
      responsableNuevo: responsable,
      compacto,
      marca: filtroMarca,
      vista,
      agrupado,
    }
    try {
      localStorage.setItem(SELECCIONES, JSON.stringify(selecciones))
    } catch {
      // Sin almacenamiento las selecciones duran lo que dure la pestaña.
    }
  }, [filtroAreas, filtroOrganizaciones, filtroProyectos, filtroPerfiles, proyectoId, responsable, compacto, filtroMarca, vista, agrupado])

  // La dirección lleva el pendiente abierto, para poder compartirla o recargar sin perderlo.
  useEffect(() => {
    const url = new URL(window.location.href)
    if (abierto) url.searchParams.set("p", abierto)
    else url.searchParams.delete("p")
    if (vista === "funcionalidades" && funcionalidad) url.searchParams.set("f", funcionalidad)
    else url.searchParams.delete("f")
    window.history.replaceState(null, "", url)
  }, [abierto, vista, funcionalidad])

  const fallar = useCallback(
    (err: unknown) => {
      if (esNoAutorizado(err)) onSalir()
      else setError(mensajeDeError(err))
    },
    [onSalir]
  )

  // Se ve al instante; si no se pudo guardar, vuelve a como estaba.
  async function cambiarAvisosPorCorreo(activo: boolean) {
    const conAvisos = (valor: boolean) =>
      setUsuario((antes) => antes?.avisos_por_correo ? { ...antes, avisos_por_correo: { ...antes.avisos_por_correo, activo: valor } } : antes)
    conAvisos(activo)
    try {
      await api.guardarAvisosPorCorreo(credenciales, activo)
      toast.success(activo ? "Te llegarán por correo los avisos que no veas" : "Ya no te llegarán avisos por correo")
    } catch (err) {
      conAvisos(!activo)
      fallar(err)
    }
  }

  const recargar = useCallback(async () => {
    try {
      const [pendientes, nuevosPerfiles, organizaciones, proyectos, nuevasEtiquetas, nuevasAreas, yo] = await Promise.all([
        api.listar(credenciales),
        api.perfiles.listar(credenciales),
        api.organizaciones.listar(credenciales),
        api.proyectos.listar(credenciales),
        api.etiquetas.listar(credenciales),
        api.areas.listar(credenciales),
        api.yo(credenciales),
      ])
      setTarjetas(pendientes.map(aTarjeta))
      setPerfiles(nuevosPerfiles)
      setAreas(nuevasAreas)
      setCatalogo({ organizaciones, proyectos })
      setEtiquetas(nuevasEtiquetas)
      setAhora(Date.now())
      setUsuario(yo)
      // Un pendiente que ya no existe (o que no se puede ver) no queda abierto.
      setAbierto((actual) => (actual && pendientes.some((p) => p.id === actual) ? actual : null))
      setError("")
    } catch (err) {
      // Sin conexión no se muestra el error: lo dicen el indicador y su aviso, y al reconectar se vuelve a cargar.
      if (esSinConexion(err)) revisarConexion()
      else fallar(err)
    } finally {
      setCargando(false)
    }
  }, [credenciales, fallar])

  // Al volver a la pestaña se recarga, por si alguien más movió algo.
  useEffect(() => {
    recargar()
    const alVolver = () => document.visibilityState === "visible" && recargar()
    document.addEventListener("visibilitychange", alVolver)
    return () => document.removeEventListener("visibilitychange", alVolver)
  }, [recargar])

  // Cambios en tiempo real: cuando otra persona (u otra pestaña) cambia algo, el tablero se pone al día.
  // Varios avisos seguidos se juntan en una sola recarga; mientras se arrastra, se espera a soltar.
  useEffect(() => conectarCambios(credenciales, onSalir), [credenciales, onSalir])
  const recargarPronto = useCallback(() => {
    window.clearTimeout(recargaPendiente.current)
    recargaPendiente.current = window.setTimeout(() => {
      if (arrastrando.current) recargarAlSoltar.current = true
      else recargar()
    }, 250)
  }, [recargar])
  useEffect(() => () => window.clearTimeout(recargaPendiente.current), [])
  useCambios((cambio) => {
    // El aviso de un pendiente que esperaba su tipo es la respuesta de la IA: el tipo llega con la recarga.
    if (cambio.pendiente_id && eligiendoTipo.has(cambio.pendiente_id)) dejarDeElegir(cambio.pendiente_id, 1500)
    // El buzón es aparte: no cambia el tablero.
    if (!["ia", "presencia", "memoria", "anuncios", "buzon"].includes(cambio.tipo)) recargarPronto()
  })

  const dejarDeElegir = useCallback((id: string, enMs: number) => {
    window.setTimeout(
      () =>
        setEligiendoTipo((actuales) => {
          if (!actuales.has(id)) return actuales
          const nuevos = new Set(actuales)
          nuevos.delete(id)
          return nuevos
        }),
      enMs
    )
  }, [])

  const perfilesPorId = useMemo(() => new Map(perfiles.map((perfil) => [perfil.id, perfil])), [perfiles])
  const proyectosPorId = useMemo(() => new Map(catalogo.proyectos.map((proyecto) => [proyecto.id, proyecto])), [catalogo])
  const organizacionesPorId = useMemo(
    () => new Map(catalogo.organizaciones.map((organizacion) => [organizacion.id, organizacion])),
    [catalogo]
  )
  const grupos = useMemo(() => agrupar(catalogo), [catalogo])
  const etiquetasPorId = useMemo(() => new Map(etiquetas.map((etiqueta) => [etiqueta.id, etiqueta])), [etiquetas])
  const etiquetasOrdenadas = useMemo(() => [...etiquetas].sort(porNombre), [etiquetas])

  // Áreas: todos ven todas, pero sin elegir se ve la de quien entró (la primera); una que ya no existe deja de filtrar.
  const areasPorId = useMemo(() => new Map(areas.map((area) => [area.id, area])), [areas])
  const yoId = usuario?.perfil_id ?? null
  const misAreas = useMemo(() => (yoId ? areas.filter((area) => area.miembros.includes(yoId)) : []), [areas, yoId])
  // Se ven las áreas elegidas (vacío: todas); sin elegir, la de quien entró. Las que ya no existen dejan de filtrar.
  const areasFiltradas = useMemo(
    () => (filtroAreas === null ? (misAreas[0] ? [misAreas[0].id] : []) : filtroAreas.filter((id) => id === SIN_AREA || areasPorId.has(id))),
    [filtroAreas, misAreas, areasPorId]
  )
  // Con una sola elegida, lo nuevo va a ella y se ve su forma de trabajar (tipos, personas).
  const areaFiltrada = areasFiltradas.length === 1 ? areasFiltradas[0] : null
  const areaDelFiltro = areaFiltrada && areaFiltrada !== SIN_AREA ? areasPorId.get(areaFiltrada) : undefined
  const enArea = useCallback(
    (tarjeta: Pendiente) => areasFiltradas.length === 0 || areasFiltradas.includes(tarjeta.area_id ?? SIN_AREA),
    [areasFiltradas]
  )
  // Lo nuevo va al área que se está viendo; viendo todas o varias, a la de su responsable o la de quien lo crea (lo decide el servidor).
  const areaParaNuevos = areaFiltrada === null ? undefined : areaFiltrada === SIN_AREA ? null : areaFiltrada

  // Lo que no tiene proyecto, o tiene uno suelto, cae en "Sin organización".
  const claveOrganizacion = useCallback(
    (tarjeta: Pendiente) => (tarjeta.proyecto_id && proyectosPorId.get(tarjeta.proyecto_id)?.organizacion_id) || SIN_ORGANIZACION,
    [proyectosPorId]
  )
  const organizacionDeProyecto = useCallback(
    (id: string) => proyectosPorId.get(id)?.organizacion_id ?? SIN_ORGANIZACION,
    [proyectosPorId]
  )

  // Un filtro que apunta a algo borrado deja de filtrar.
  const organizacionesFiltradas = useMemo(
    () => filtroOrganizaciones.filter((clave) => clave === SIN_ORGANIZACION || organizacionesPorId.has(clave)),
    [filtroOrganizaciones, organizacionesPorId]
  )
  const proyectosFiltrados = useMemo(() => filtroProyectos.filter((id) => proyectosPorId.has(id)), [filtroProyectos, proyectosPorId])
  // Con una sola organización o un solo proyecto elegidos, el formulario los toma.
  const organizacionFiltrada = organizacionesFiltradas.length === 1 ? organizacionesFiltradas[0] : null
  const organizacionDelFiltro = organizacionFiltrada ? organizacionesPorId.get(organizacionFiltrada) : undefined

  // Se elige organización, luego proyecto y luego persona: las personas son los involucrados de esas organizaciones.
  const personasDe = useCallback(
    (claves: string[]) => {
      if (claves.length === 0) return perfiles
      const ids = new Set(claves.flatMap((clave) => involucrados(perfiles, organizacionesPorId.get(clave)).map((perfil) => perfil.id)))
      return perfiles.filter((perfil) => ids.has(perfil.id))
    },
    [perfiles, organizacionesPorId]
  )
  const personasDelFiltro = useMemo(() => personasDe(organizacionesFiltradas), [personasDe, organizacionesFiltradas])
  // Las personas de las áreas que se ven: las que están en alguna o tienen algo de ellas a su cargo. Un área sin nadie
  // no tiene personas; "Sin área" las tiene a todas.
  const estaEnArea = useCallback(
    (perfilId: string, areaId: string | null) => {
      const area = areaId && areaId !== SIN_AREA ? areasPorId.get(areaId) : undefined
      if (!area || area.miembros.includes(perfilId)) return true
      return tarjetas.some((tarjeta) => tarjeta.perfil_id === perfilId && tarjeta.area_id === area.id)
    },
    [areasPorId, tarjetas]
  )
  const estaEnAreas = useCallback(
    (perfilId: string, areaIds: string[]) => areaIds.length === 0 || areaIds.some((areaId) => estaEnArea(perfilId, areaId)),
    [estaEnArea]
  )
  const perfilesFiltrados = useMemo(
    () =>
      filtroPerfiles.filter(
        (id) => id === NADIE || (personasDelFiltro.some((perfil) => perfil.id === id) && estaEnAreas(id, areasFiltradas))
      ),
    [filtroPerfiles, personasDelFiltro, estaEnAreas, areasFiltradas]
  )
  // Quita de las personas elegidas (y del formulario, si el filtro la puso ahí) a quienes ya no entran.
  function soltarPersonas(fuera: string[]) {
    if (fuera.length === 0) return
    setFiltroPerfiles(perfilesFiltrados.filter((id) => !fuera.includes(id)))
    if (fuera.includes(responsable)) setResponsable(NADIE)
  }
  // Marca o desmarca un área (null: todas). Quien estaba elegido y no es de ninguna de las que quedan deja de estarlo.
  function elegirArea(area: string | null) {
    const nuevas = area === null ? [] : alternar(areasFiltradas, area)
    setFiltroAreas(nuevas)
    soltarPersonas(perfilesFiltrados.filter((id) => id !== NADIE && !estaEnAreas(id, nuevas)))
  }

  // Un tipo o una etiqueta que ya no existe deja de filtrar.
  const marcaFiltrada =
    filtroMarca !== null &&
    (filtroMarca.startsWith(PREFIJO_TIPO) ? tipoDe(areas, null, filtroMarca.slice(PREFIJO_TIPO.length)) : etiquetasPorId.has(filtroMarca))
      ? filtroMarca
      : null

  const filtrando = soloUrgentes || organizacionesFiltradas.length > 0 || proyectosFiltrados.length > 0 || perfilesFiltrados.length > 0 || marcaFiltrada !== null

  // Los proyectos elegidos acotan solo su organización: con Mayugo › Web y practidev, se ve Web y todo practidev.
  const enOrganizacionYProyecto = useCallback(
    (tarjeta: Tarjeta) => {
      const clave = claveOrganizacion(tarjeta)
      if (organizacionesFiltradas.length > 0 && !organizacionesFiltradas.includes(clave)) return false
      const suyos = proyectosFiltrados.filter((id) => organizacionDeProyecto(id) === clave)
      return suyos.length === 0 || (tarjeta.proyecto_id !== null && suyos.includes(tarjeta.proyecto_id))
    },
    [organizacionesFiltradas, proyectosFiltrados, claveOrganizacion, organizacionDeProyecto]
  )
  const conPersona = useCallback(
    (tarjeta: Tarjeta) => perfilesFiltrados.length === 0 || perfilesFiltrados.includes(tarjeta.perfil_id ?? NADIE),
    [perfilesFiltrados]
  )
  const conMarca = useCallback(
    (tarjeta: Tarjeta) =>
      marcaFiltrada === null ||
      (marcaFiltrada.startsWith(PREFIJO_TIPO) ? tarjeta.tipo === marcaFiltrada.slice(PREFIJO_TIPO.length) : tarjeta.etiquetas.includes(marcaFiltrada)),
    [marcaFiltrada]
  )

  // Los hechos de hace más de 2 días se archivan: no cuentan en los números del tablero y en Hecho se ven solo si se piden.
  const esArchivado = useCallback(
    (tarjeta: Tarjeta) => tarjeta.column === "hecho" && tarjeta.hecho_en !== null && Date.parse(tarjeta.hecho_en) < ahora - ARCHIVAR_MS,
    [ahora]
  )
  const sinArchivar = useMemo(() => tarjetas.filter((tarjeta) => !esArchivado(tarjeta)), [tarjetas, esArchivado])
  const porArea = useMemo(() => contar(sinArchivar, (tarjeta) => tarjeta.area_id ?? SIN_AREA), [sinArchivar])
  const recientes = useMemo(() => sinArchivar.filter(enArea), [sinArchivar, enArea])
  const archivadosVisibles = useMemo(
    () =>
      tarjetas.filter(
        (tarjeta) => esArchivado(tarjeta) && enArea(tarjeta) && enOrganizacionYProyecto(tarjeta) && conPersona(tarjeta) && conMarca(tarjeta)
      ),
    [tarjetas, esArchivado, enArea, enOrganizacionYProyecto, conPersona, conMarca]
  )

  // Lo que queda con la organización, el proyecto y el tipo o etiqueta elegidos; de ahí salen los números de cada persona.
  const enAlcance = useMemo(
    () => recientes.filter((tarjeta) => enOrganizacionYProyecto(tarjeta) && conMarca(tarjeta)),
    [recientes, enOrganizacionYProyecto, conMarca]
  )

  // Los checklists que mañana crean su pendiente, con los mismos filtros (su área es la suya o la de su responsable).
  const checklists = useChecklists(credenciales)
  const horaDeChecklists = useMemo(() => new Map(checklists.map((lista) => [lista.id, lista.hora])), [checklists])
  const manana = mananaEnElEquipo(ahora)
  const checklistsDeManana = useMemo(
    () =>
      marcaFiltrada !== null || soloUrgentes
        ? []
        : checklists.filter((lista) => {
            if (!lista.activo || !lista.dias.includes(manana.dia)) return false
            const areaId = lista.area_id ?? (lista.perfil_id ? areas.find((area) => area.miembros.includes(lista.perfil_id!))?.id : undefined) ?? null
            const comoTarjeta = { area_id: areaId, perfil_id: lista.perfil_id, proyecto_id: lista.proyecto_id } as Tarjeta
            return enArea(comoTarjeta) && enOrganizacionYProyecto(comoTarjeta) && conPersona(comoTarjeta)
          }),
    [checklists, manana.dia, areas, marcaFiltrada, soloUrgentes, enArea, enOrganizacionYProyecto, conPersona]
  )
  const esUrgente = (tarjeta: Tarjeta) => tarjeta.urgente_en !== null && tarjeta.column !== "hecho"
  const urgentesEnAlcance = enAlcance.filter((tarjeta) => esUrgente(tarjeta) && conPersona(tarjeta)).length
  const partesPorPadre = useMemo(() => {
    const partes = new Map<string, Tarjeta[]>()
    for (const tarjeta of tarjetas) if (tarjeta.padre_id) partes.set(tarjeta.padre_id, [...(partes.get(tarjeta.padre_id) ?? []), tarjeta])
    return partes
  }, [tarjetas])
  const coinciden = useMemo(
    () => enAlcance.filter((tarjeta) => conPersona(tarjeta) && (!soloUrgentes || (tarjeta.urgente_en !== null && tarjeta.column !== "hecho"))),
    [enAlcance, conPersona, soloUrgentes]
  )

  // Agrupado, cada parte va dentro de la tarjeta de su funcionalidad, que sale aunque solo coincida la parte (la de la persona
  // elegida, por ejemplo). Si su funcionalidad no está a la vista (otro filtro, archivada…), la parte conserva su tarjeta.
  const visibles = useMemo(() => {
    if (!agrupado) return coinciden
    const posibles = new Set(recientes.filter(enOrganizacionYProyecto).map((tarjeta) => tarjeta.id))
    const ids = new Set(coinciden.map((tarjeta) => (tarjeta.padre_id && posibles.has(tarjeta.padre_id) ? tarjeta.padre_id : tarjeta.id)))
    return recientes.filter((tarjeta) => ids.has(tarjeta.id))
  }, [agrupado, coinciden, recientes, enOrganizacionYProyecto])

  // El buscador de cada columna mira el número (#73), el título, la descripción, el proyecto, la persona, el tipo y las etiquetas.
  const textoDe = useCallback(
    (tarjeta: Tarjeta) => {
      const proyecto = tarjeta.proyecto_id ? proyectosPorId.get(tarjeta.proyecto_id) : undefined
      const organizacion = proyecto?.organizacion_id ? organizacionesPorId.get(proyecto.organizacion_id) : undefined
      const perfil = tarjeta.perfil_id ? perfilesPorId.get(tarjeta.perfil_id) : undefined
      const etiquetasDe = tarjeta.etiquetas.map((id) => etiquetasPorId.get(id)?.nombre)
      return [`#${tarjeta.numero}`, tarjeta.texto, tarjeta.resumen, organizacion?.nombre, proyecto?.nombre, perfil?.nombre ?? "Sin asignar", tarjeta.tipo, ...etiquetasDe]
        .filter(Boolean)
        .join(" ")
    },
    [proyectosPorId, organizacionesPorId, perfilesPorId, etiquetasPorId]
  )
  // Agrupado, también se encuentra una funcionalidad por lo que dicen sus partes.
  const textoParaBuscar = useCallback(
    (tarjeta: Tarjeta) => (agrupado ? [tarjeta, ...(partesPorPadre.get(tarjeta.id) ?? [])].map(textoDe).join(" ") : textoDe(tarjeta)),
    [agrupado, partesPorPadre, textoDe]
  )
  const archivadosEnBusqueda = useMemo(() => {
    const conTarjeta = new Set(agrupado ? [...visibles, ...archivadosVisibles].map((tarjeta) => tarjeta.id) : [])
    return archivadosVisibles
      .filter((tarjeta) => !(tarjeta.padre_id && conTarjeta.has(tarjeta.padre_id)) && coincide(textoParaBuscar(tarjeta), busquedas.hecho ?? ""))
      .sort(porHechoReciente)
  }, [agrupado, visibles, archivadosVisibles, busquedas, textoParaBuscar])
  // Los archivados que se pidieron van al final de Hecho, después de lo reciente.
  const archivadosEnColumna = useMemo(() => archivadosEnBusqueda.slice(0, archivadosMostrados), [archivadosEnBusqueda, archivadosMostrados])
  const enColumnas = useMemo(
    () =>
      enSuOrden([
        ...visibles.filter((tarjeta) => tarjeta.id === arrastrada || coincide(textoParaBuscar(tarjeta), busquedas[tarjeta.column] ?? "")),
        ...archivadosEnColumna,
      ]),
    [visibles, arrastrada, busquedas, textoParaBuscar, archivadosEnColumna]
  )

  const porOrganizacion = useMemo(() => contar(recientes, claveOrganizacion), [recientes, claveOrganizacion])
  const porProyecto = useMemo(() => contar(recientes, (tarjeta) => tarjeta.proyecto_id), [recientes])
  const asignados = useMemo(() => contar(tarjetas, (tarjeta) => tarjeta.perfil_id ?? NADIE), [tarjetas])
  const asignadosEnAlcance = useMemo(() => contar(enAlcance, (tarjeta) => tarjeta.perfil_id ?? NADIE), [enAlcance])
  // Los números de cada tipo y etiqueta, con los demás filtros.
  const paraMarcas = useMemo(() => recientes.filter((tarjeta) => enOrganizacionYProyecto(tarjeta) && conPersona(tarjeta)), [recientes, enOrganizacionYProyecto, conPersona])
  const porTipo = useMemo(() => contar(paraMarcas, (tarjeta) => tarjeta.tipo), [paraMarcas])
  const porEtiqueta = useMemo(() => {
    const conteo = new Map<string, number>()
    for (const tarjeta of paraMarcas) for (const id of tarjeta.etiquetas) conteo.set(id, (conteo.get(id) ?? 0) + 1)
    return conteo
  }, [paraMarcas])
  // Los de las áreas elegidas primero (su color manda si otra área tiene la misma clave).
  const tiposEnUso = todosLosTipos([...areas.filter((area) => areasFiltradas.includes(area.id)), ...areas]).filter(
    (tipo) => porTipo.has(tipo.clave) || marcaFiltrada === `${PREFIJO_TIPO}${tipo.clave}`
  )

  // Los proyectos de las organizaciones elegidas en el filtro.
  const proyectosDelFiltro = grupos
    .filter((grupo) => organizacionesFiltradas.includes(grupo.organizacion?.id ?? SIN_ORGANIZACION))
    .flatMap((grupo) => grupo.proyectos)

  const hayCatalogo = catalogo.organizaciones.length > 0 || catalogo.proyectos.length > 0

  // Lo elegido en cada filtro, para la línea de los filtros comprimidos.
  const nombres = (ids: string[], nombre: (id: string) => string | undefined) => ids.map((id) => nombre(id) ?? "").filter(Boolean).join(", ")
  const migas = [
    areas.length > 0 && {
      clave: "areas",
      elegido: areasFiltradas.length > 0,
      texto: nombres(areasFiltradas, (id) => (id === SIN_AREA ? "Sin área" : areasPorId.get(id)?.nombre)) || "Todas las áreas",
    },
    organizacionesFiltradas.length > 0 && {
      clave: "organizaciones",
      elegido: true,
      texto: nombres(organizacionesFiltradas, (id) => (id === SIN_ORGANIZACION ? "Sin organización" : organizacionesPorId.get(id)?.nombre)),
    },
    proyectosFiltrados.length > 0 && { clave: "proyectos", elegido: true, texto: nombres(proyectosFiltrados, (id) => proyectosPorId.get(id)?.nombre) },
    {
      clave: "personas",
      elegido: perfilesFiltrados.length > 0,
      texto: nombres(perfilesFiltrados, (id) => (id === NADIE ? "Sin asignar" : perfilesPorId.get(id)?.nombre)) || "Todos",
    },
    marcaFiltrada !== null && {
      clave: "marca",
      elegido: true,
      texto: marcaFiltrada.startsWith(PREFIJO_TIPO) ? marcaFiltrada.slice(PREFIJO_TIPO.length) : (etiquetasPorId.get(marcaFiltrada)?.nombre ?? ""),
    },
    soloUrgentes && { clave: "urgentes", elegido: true, texto: "Urgentes" },
  ].filter((miga): miga is { clave: string; elegido: boolean; texto: string } => Boolean(miga))
  const botonComprimir = (
    <CollapsibleTrigger asChild>
      <Button variant="ghost" size="icon" className="size-9 shrink-0 text-muted-foreground" aria-label="Comprimir los filtros" title="Comprimir los filtros">
        <ChevronsDownUp />
      </Button>
    </CollapsibleTrigger>
  )

  const miPerfil = usuario?.perfil_id ? perfilesPorId.get(usuario.perfil_id) : null
  // Lo que quien entró tiene en Por hacer, en todo el tablero: sin filtros, en el orden de la columna.
  const misPorHacer = useMemo(
    () => (usuario?.perfil_id ? tarjetas.filter((tarjeta) => tarjeta.column === "pendiente" && tarjeta.perfil_id === usuario.perfil_id) : []),
    [tarjetas, usuario?.perfil_id]
  )
  usePresencia(credenciales, Boolean(usuario?.perfil_id))

  // Anuncios: los que son para uno y no leyó, y arriba del tablero los fijados para todos, para sus áreas o para la que ve.
  const { anuncios, setAnuncios } = useAnuncios(credenciales, onSalir)
  // Lo que es para uno y no leyó sale en un modal al entrar (y si llega algo nuevo), hasta marcar «Entendido».
  const anunciosPorLeer = useMemo(
    () => anuncios.filter((anuncio) => anuncio.para_mi && !anuncio.leido).sort((a, b) => a.creado_en.localeCompare(b.creado_en)),
    [anuncios]
  )
  const anunciosSinLeer = anunciosPorLeer.length
  const anunciosFijados = anuncios.filter(
    (anuncio) =>
      anuncio.fijado &&
      (anuncio.areas.length === 0 || anuncio.areas.some((id) => areasFiltradas.includes(id) || misAreas.some((area) => area.id === id)))
  )
  useEffect(() => {
    if (ventana === "anuncios") return
    const url = new URL(window.location.href)
    if (!url.searchParams.has("anuncios")) return
    url.searchParams.delete("anuncios")
    window.history.replaceState(null, "", url)
  }, [ventana])

  const barraBuzon = useBarraBuzon(usuario?.perfil_id ?? null)
  const verBuzonEnGrande = (id: string | null) => {
    setConversacionElegida(id)
    setVentana("buzon")
  }
  // Buzón: mensajes privados y sugerencias. Un mensaje nuevo suena y avisa (salvo que se esté leyendo esa conversación).
  const {
    conversaciones,
    recargar: recargarBuzon,
    marcarLeida: marcarConversacionLeida,
    sinLeer: mensajesSinLeer,
  } = useBuzon(credenciales, usuario?.perfil_id ?? null, perfilesPorId, {
    leyendo: ventana === "buzon" ? conversacionElegida : barraBuzon.activa,
    // Con el buzón en grande (su capa no deja tocar el aviso) o la conversación a la vista abajo, basta con que suene.
    onNuevo: ({ conversacion, nombre, autor, texto, mencionado }) =>
      ventana !== "buzon" &&
      !barraBuzon.visibles.includes(conversacion.id) &&
      toast(conversacion.tipo === "directa" || conversacion.automatico === "ia" ? nombre : mencionado ? `${autor} te mencionó en ${nombre}` : `${autor} · ${nombre}`, {
        id: `buzon-${conversacion.id}`,
        duration: 10_000,
        description: texto.length > 140 ? `${texto.slice(0, 140)}…` : texto,
        icon: <Inbox className="size-4" />,
        action: {
          label: "Abrir",
          onClick: () => (barraBuzon.cabe ? barraBuzon.abrir(conversacion.id) : verBuzonEnGrande(conversacion.id)),
        },
      }),
    onSalir,
  })
  useEffect(() => {
    if (ventana === "buzon") return
    const url = new URL(window.location.href)
    if (!url.searchParams.has("buzon")) return
    url.searchParams.delete("buzon")
    window.history.replaceState(null, "", url)
  }, [ventana])

  // Seguimiento, como en Miro: los demás ven dónde anda uno y su mouse, y uno puede seguir a alguien (ver lib/seguimiento.ts).
  // Lo que se tiene abierto encima del tablero (Actividad, la campana…) y, en un pendiente, si el chat o el historial.
  const miSeccion = hechosAbiertos ? "hechos-anteriores" : esSeccion(ventana) ? ventana : null
  const [pestanaDetalle, setPestanaDetalle] = useState<Pestana>("chat")
  const miLugar: Lugar = abierto ? { tipo: "pendiente", id: abierto, pestana: pestanaDetalle } : { tipo: "tablero", seccion: miSeccion }
  useCompartirSeguimiento(credenciales, usuario?.perfil_id ? miLugar : null)
  const verCursores = useVerCursores()
  const lugares = useLugares()
  const [siguiendo, setSiguiendo] = useState<string | null>(null)
  const seguido = siguiendo ? perfilesPorId.get(siguiendo) : undefined
  const lugarSeguido = siguiendo ? lugares.get(siguiendo) : undefined
  const tituloDe = useCallback((id: string) => tarjetas.find((tarjeta) => tarjeta.id === id)?.texto, [tarjetas])
  // Se abre lo que abre quien se sigue (un pendiente o una sección) y se cierra lo que cierra; si se va, se lo deja de
  // seguir. Lo demás que uno tenga abierto (Apariencia, por ejemplo) no se toca.
  const irConSeguido = useCallback(
    (perfilId: string) => {
      const lugar = lugaresActuales().get(perfilId)
      if (!lugar) {
        setSiguiendo(null)
        toast(`${perfilesPorId.get(perfilId)?.nombre ?? "Quien seguías"} se desconectó`)
        return
      }
      if (lugar.lugar === "notas") return
      const seccion = lugar.lugar === "tablero" && esSeccion(lugar.seccion) ? lugar.seccion : null
      setHechosAbiertos(seccion === "hechos-anteriores")
      setVentana((actual) => (seccion && seccion !== "hechos-anteriores" ? seccion : esSeccion(actual) ? null : actual))
      if (lugar.lugar === "tablero") setAbierto(null)
      else if (lugar.pendiente_id) setAbierto(lugar.pendiente_id)
    },
    [perfilesPorId]
  )
  const seguir = useCallback(
    (perfilId: string | null) => {
      setSiguiendo(perfilId)
      if (perfilId) irConSeguido(perfilId)
    },
    [irConSeguido]
  )
  useEffect(() => {
    if (!siguiendo) return
    let antes = lugaresActuales().get(siguiendo)
    return vigilarLugares(() => {
      const ahora = lugaresActuales().get(siguiendo)
      if (ahora === antes) return
      antes = ahora
      irConSeguido(siguiendo)
    })
  }, [siguiendo, irConSeguido])
  // Tocar, hacer scroll o usar el teclado lo deja de seguir (menos en su barra). Esc no cierra además el pendiente.
  useEffect(() => {
    if (!siguiendo) return
    const dejar = (evento: Event) => {
      if (evento.target instanceof Element && evento.target.closest("[data-seguimiento-barra]")) return
      setSiguiendo(null)
    }
    const tecla = (evento: KeyboardEvent) => {
      if (["Shift", "Control", "Alt", "Meta"].includes(evento.key)) return
      if (evento.key === "Escape") {
        evento.preventDefault()
        evento.stopPropagation()
      }
      setSiguiendo(null)
    }
    window.addEventListener("pointerdown", dejar, true)
    window.addEventListener("wheel", dejar, { capture: true, passive: true })
    window.addEventListener("keydown", tecla, true)
    return () => {
      window.removeEventListener("pointerdown", dejar, true)
      window.removeEventListener("wheel", dejar, { capture: true })
      window.removeEventListener("keydown", tecla, true)
    }
  }, [siguiendo])

  // Para el ejemplo del recordatorio de evidencia: quien creó el pendiente, o si fue uno mismo, otra persona del equipo.
  const creadorDelRecordado = recordatorio ? tarjetas.find((t) => t.id === recordatorio.pendiente.id)?.creado_por : null
  const otroDelEquipo =
    (creadorDelRecordado && creadorDelRecordado !== usuario?.perfil_id ? perfilesPorId.get(creadorDelRecordado) : undefined) ??
    perfiles.find((perfil) => perfil.id !== usuario?.perfil_id) ??
    null

  // La fuente y el tamaño del perfil. Mientras se eligen en Apariencia, manda lo que se está probando ahí; al cerrar sin
  // guardar, vuelve la guardada.
  const apariencia = usuario?.apariencia ?? APARIENCIA_NORMAL
  const conUsuario = usuario !== null
  const eligiendoApariencia = ventana === "apariencia"
  useEffect(() => {
    if (conUsuario && !eligiendoApariencia) aplicarApariencia({ fuente: apariencia.fuente, tamano: apariencia.tamano })
  }, [conUsuario, eligiendoApariencia, apariencia.fuente, apariencia.tamano])

  const abribles = useMemo(() => new Set(tarjetas.map((tarjeta) => tarjeta.id)), [tarjetas])

  // Lo guardado puede apuntar a algo borrado o que esta cuenta no ve: entonces el campo queda vacío.
  // Sin un proyecto elegido, lo nuevo va al «Sin proyecto» de la organización que se está viendo o, viendo todas (o varias
  // con ella), de la empresa del equipo. Fuera de todas, solo si se elige o si es lo que se está viendo.
  const principal = organizacionPrincipal(catalogo)?.id
  const organizacionParaNuevos =
    organizacionesFiltradas.length === 0 || (principal && organizacionesFiltradas.includes(principal)) ? principal : organizacionesFiltradas[0]
  const proyectoDelFormulario =
    proyectoId === SIN_ORGANIZACION ? null : proyectoId && proyectosPorId.has(proyectoId) ? proyectoId : sinProyectoDe(catalogo, organizacionParaNuevos)
  // En el formulario, como en los filtros, se asigna a los involucrados de la organización del proyecto elegido.
  const organizacionDelFormulario = organizacionDe(catalogo, proyectoDelFormulario)
  const personasDelFormulario = involucrados(perfiles, organizacionDelFormulario)
  const responsableDelFormulario = personasDelFormulario.some((perfil) => perfil.id === responsable) ? responsable : NADIE
  // Con un tipo o una etiqueta en el filtro, lo nuevo lo lleva para no desaparecer.
  const tipoDelFiltro = marcaFiltrada?.startsWith(PREFIJO_TIPO) ? (marcaFiltrada.slice(PREFIJO_TIPO.length) as Pendiente["tipo"]) : null
  const etiquetasDelFiltro = marcaFiltrada && !marcaFiltrada.startsWith(PREFIJO_TIPO) ? [marcaFiltrada] : []

  function etiquetaDeProyecto(id: string | null) {
    const proyecto = id ? proyectosPorId.get(id) : undefined
    const organizacion = proyecto?.organizacion_id ? organizacionesPorId.get(proyecto.organizacion_id) : undefined
    return proyecto ? (organizacion ? `${organizacion.nombre} › ${proyecto.nombre}` : proyecto.nombre) : null
  }

  // El formulario toma lo que marcan los filtros, para que lo nuevo quede donde se está mirando.
  // Al quitar un filtro, el campo se vacía solo si todavía tenía lo que el filtro le había puesto.
  // Cada filtro marca y desmarca (null: todos). Con uno solo elegido, el formulario lo toma.
  function filtrarPorPerfil(clave: string | null) {
    const nuevos = clave === null ? [] : alternar(perfilesFiltrados, clave)
    setFiltroPerfiles(nuevos)
    if (nuevos.length === 1) setResponsable(nuevos[0])
    else if (perfilesFiltrados.includes(responsable)) setResponsable(NADIE)
  }

  function verOrganizaciones(nuevas: string[]) {
    setFiltroOrganizaciones(nuevas)
    // Los proyectos de una organización que ya no está dejan de filtrar.
    const proyectos = proyectosFiltrados.filter((id) => nuevas.includes(organizacionDeProyecto(id)))
    setFiltroProyectos(proyectos)
    // Quien no está en ninguna de las organizaciones elegidas deja de filtrarse (y de rellenar el formulario).
    const personas = personasDe(nuevas)
    soltarPersonas(perfilesFiltrados.filter((id) => id !== NADIE && !personas.some((perfil) => perfil.id === id)))
    const delFormulario = proyectoId ? proyectosPorId.get(proyectoId) : undefined
    const deOtraOrganizacion = delFormulario && nuevas.length > 0 && !nuevas.includes(delFormulario.organizacion_id ?? SIN_ORGANIZACION)
    const lePusoElFiltro = proyectoId !== null && proyectosFiltrados.includes(proyectoId) && !proyectos.includes(proyectoId)
    if (deOtraOrganizacion || lePusoElFiltro) setProyectoId(proyectos.length === 1 ? proyectos[0] : null)
  }

  function filtrarPorProyecto(id: string | null) {
    const nuevos = id === null ? [] : alternar(proyectosFiltrados, id)
    setFiltroProyectos(nuevos)
    if (nuevos.length === 1) setProyectoId(nuevos[0])
    else if (proyectoId !== null && proyectosFiltrados.includes(proyectoId)) setProyectoId(null)
  }

  // Deja de filtrar por todo menos el área, que es donde se trabaja.
  function limpiarFiltros() {
    if (perfilesFiltrados.includes(responsable)) setResponsable(NADIE)
    if (proyectoId !== null && proyectosFiltrados.includes(proyectoId)) setProyectoId(null)
    setFiltroOrganizaciones([])
    setFiltroProyectos([])
    setFiltroPerfiles([])
    setFiltroMarca(null)
    setSoloUrgentes(false)
  }

  const abrirPendiente = useCallback((id: string) => setAbierto(id), [])

  // Se ve al instante, para poder marcar varias personas seguidas; si falla, vuelve a como estaba.
  async function cambiarInvolucrados(organizacion: Organizacion, miembros: string[]) {
    setCatalogo((actual) => conOrganizacion(actual, { ...organizacion, miembros }))
    try {
      await api.organizaciones.actualizar(credenciales, organizacion.id, { miembros })
      setError("")
    } catch (err) {
      setCatalogo((actual) => conOrganizacion(actual, organizacion))
      fallar(err)
    }
  }

  const abiertos = tarjetas.filter((tarjeta) => tarjeta.column !== "hecho").length

  // Los que borra «Borrar los hechos»: con tarjeta a la vista y que coinciden ellos mismos con los filtros (no solo una parte).
  const idsQueCoinciden = new Set(coinciden.map((tarjeta) => tarjeta.id))
  const hechosVisibles = visibles.filter((tarjeta) => tarjeta.column === "hecho" && idsQueCoinciden.has(tarjeta.id))
  const hechosConPartes = agrupado && hechosVisibles.some((tarjeta) => partesPorPadre.has(tarjeta.id))

  const pendienteAbierto = tarjetas.find((tarjeta) => tarjeta.id === abierto) ?? null

  // «Sin organización» se elige cada vez: al cerrar la ventana no se queda para lo siguiente.
  const soltarSinOrganizacion = () => setProyectoId((actual) => (actual === SIN_ORGANIZACION ? null : actual))

  function abrirCrear(estado: Estado = "pendiente") {
    setDestino(estado)
    setModoDeCrear("mano")
    setVentana("crear")
  }

  // La C abre la ventana de crear, si no se está escribiendo ni hay algo abierto encima.
  const puedeCrearConTecla = vista === "tablero" && !cargando && ventana === null && !abierto && !hechosAbiertos
  useEffect(() => {
    if (!puedeCrearConTecla) return
    const tecla = (event: globalThis.KeyboardEvent) => {
      if (event.key.toLowerCase() !== "c" || event.metaKey || event.ctrlKey || event.altKey || event.repeat || event.defaultPrevented) return
      if (event.target instanceof Element && event.target.closest("input, textarea, select, [contenteditable]:not([contenteditable=false])")) return
      if (document.querySelector("[role=dialog][data-state=open], [role=alertdialog][data-state=open], [role=menu], [role=listbox]")) return
      event.preventDefault()
      setDestino("pendiente")
      setModoDeCrear("mano")
      setVentana("crear")
    }
    window.addEventListener("keydown", tecla)
    return () => window.removeEventListener("keydown", tecla)
  }, [puedeCrearConTecla])

  // ⌘K (o Ctrl+K) abre el buscador de pendientes; otra vez, lo cierra. No encima de otra ventana, ni en el editor de una
  // descripción, donde ⌘K pone un enlace.
  useEffect(() => {
    if (cargando) return
    const tecla = (event: globalThis.KeyboardEvent) => {
      if (event.key.toLowerCase() !== "k" || !(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || event.repeat) return
      if (event.defaultPrevented || (event.target instanceof Element && event.target.closest("[contenteditable]:not([contenteditable=false])"))) return
      if (ventana !== null && ventana !== "buscar") return
      event.preventDefault()
      setVentana(ventana === "buscar" ? null : "buscar")
    }
    window.addEventListener("keydown", tecla)
    return () => window.removeEventListener("keydown", tecla)
  }, [cargando, ventana])

  // Pone lo nuevo arriba del tablero (como el servidor) y lo resalta. Llama a `alVerse` con si quedó a la vista.
  function ponerNuevos(nuevos: (Pendiente & { eligiendoTipo?: boolean })[], alVerse: (aLaVista: boolean) => void = () => {}) {
    const ids = new Set(nuevos.map((nuevo) => nuevo.id))
    setTarjetas((actuales) => [...nuevos.map(aTarjeta), ...actuales.filter((tarjeta) => !ids.has(tarjeta.id))])
    for (const nuevo of nuevos) {
      if (!nuevo.eligiendoTipo) continue
      setEligiendoTipo((actuales) => new Set(actuales).add(nuevo.id))
      // Por si el aviso no llega (sin conexión en tiempo real): la IA tarda como mucho un minuto.
      dejarDeElegir(nuevo.id, 65_000)
    }
    setRecienCreados(ids)
    window.clearTimeout(esperaResaltado.current)
    esperaResaltado.current = window.setTimeout(() => setRecienCreados(new Set()), 6000)
    setError("")
    // Cuando ya está dibujado.
    window.setTimeout(() => {
      const tarjeta = nuevos[0] && document.querySelector(`[data-seguir="tarjeta:${nuevos[0].id}"]`)
      const sinMovimiento = window.matchMedia("(prefers-reduced-motion: reduce)").matches
      tarjeta?.scrollIntoView({ block: "center", inline: "nearest", behavior: sinMovimiento ? "auto" : "smooth" })
      alVerse(Boolean(tarjeta))
    }, 150)
  }

  function alCrear(nuevo: Pendiente & { eligiendoTipo?: boolean }) {
    ponerNuevos([nuevo], (aLaVista) => {
      const aviso = paraWhatsApp(nuevo)
      const nombre = nuevo.perfil_id ? perfilesPorId.get(nuevo.perfil_id)?.nombre : undefined
      const columna = COLUMNAS.find(({ id }) => id === nuevo.estado)?.name
      toast.success(`#${nuevo.numero} creado en ${columna}${nombre ? `, a cargo de ${nombre}` : ""}`, {
        description: [!aLaVista && "Con los filtros de ahora no se ve en el tablero.", aviso?.enElTablero].filter(Boolean).join(" ") || undefined,
        action: { label: "Abrir", onClick: () => setAbierto(nuevo.id) },
        ...(aviso && { cancel: { label: "WhatsApp", onClick: aviso.abrir } }),
        duration: aviso ? 15000 : 8000,
      })
    })
  }

  // La tarjeta en blanco de Por hacer: igual que la barra de arriba, pero con lo que se eligió en ella. Lo creado se
  // abre en el panel lateral, para completar lo que falte.
  // Con la IA, lo escrito es el pedido: llena lo que no se eligió, el título y la descripción.
  async function crearEnColumna(elegido: DatosNuevaTarjeta, { conIa }: { conIa: boolean }) {
    try {
      let datos = elegido
      let detalle: string | null = null
      let etiquetasDeIa: string[] = []
      if (conIa) {
        const [sugerencia] = await api.ia.sugerir(credenciales, elegido.texto, elegido.proyecto_id, [], areaParaNuevos)
        if (!sugerencia) {
          setError("La IA no propuso nada con eso. Escribe un poco más de qué se trata, o usa Crear.")
          return false
        }
        // Sin un proyecto elegido, el que diga la IA (que sin uno claro devuelve ese mismo).
        const yaElegido = elegido.proyecto_id !== null && !proyectosPorId.get(elegido.proyecto_id)?.sin_proyecto
        const proyecto = yaElegido ? elegido.proyecto_id : (sugerencia.proyecto_id ?? elegido.proyecto_id)
        const personas = involucrados(perfiles, organizacionDe(catalogo, proyecto))
        const perfil = elegido.perfil_id ?? sugerencia.perfil_id
        datos = {
          texto: sugerencia.texto.trim() || elegido.texto,
          tipo: elegido.tipo ?? sugerencia.tipo,
          proyecto_id: proyecto,
          perfil_id: perfil && personas.some((persona) => persona.id === perfil) ? perfil : null,
        }
        detalle = sugerencia.detalle?.trim() || null
        etiquetasDeIa = sugerencia.etiquetas.filter((id) => etiquetasPorId.has(id))
      }
      const areaDeEsta = areaParaNuevos !== undefined ? areaParaNuevos : (areaDePersona(areas, datos.perfil_id) ?? areaDePersona(areas, yoId))
      const tiposDeEsta = tiposDelArea(areas, areaDeEsta)
      const separado = datos.tipo ? { tipo: datos.tipo, texto: datos.texto } : separarTipo(datos.texto, tiposDeEsta)
      const nuevo = await api.crear(credenciales, {
        texto: separado.texto,
        proyecto_id: datos.proyecto_id,
        ...(areaParaNuevos !== undefined && { area_id: areaParaNuevos }),
        estado: "pendiente",
        // Un tipo que no es del área donde queda no va: sin tipo, la IA del equipo lo elige.
        tipo: separado.tipo && tiposDeEsta.some((tipo) => tipo.clave === separado.tipo) ? separado.tipo : undefined,
        perfil_id: datos.perfil_id,
        etiquetas: [...new Set([...etiquetasDelFiltro, ...etiquetasDeIa])],
        ...(detalle && { descripcion: descripcionDeTexto(detalle) }),
      })
      ponerNuevos([nuevo])
      setAbierto(nuevo.id)
      avisarPorWhatsApp(nuevo)
      return true
    } catch (err) {
      fallar(err)
      return false
    }
  }

  // Para avisarle por WhatsApp a quien recibe un pendiente de otra persona (null: es de uno mismo o de nadie).
  function paraWhatsApp(nuevo: Pendiente) {
    const asignado = nuevo.perfil_id ? perfilesPorId.get(nuevo.perfil_id) : undefined
    if (!asignado || asignado.id === usuario?.perfil_id) return null
    const enlace = enlaceWhatsApp({
      perfil: asignado,
      pendiente: nuevo,
      proyecto: etiquetaDeProyecto(nuevo.proyecto_id),
      quien: usuario?.perfil_id ? usuario.nombre : null,
    })
    return {
      asignado,
      abrir: () => void window.open(enlace, "_blank", "noopener,noreferrer"),
      // Sin contraseña todavía no puede entrar con su perfil: el aviso le espera en la campana, pero no lo verá aún.
      enElTablero: asignado.tiene_contrasena
        ? "Ya le llegó el aviso en el tablero."
        : `${asignado.nombre} aún no entra con su perfil, así que no verá el aviso en el tablero.`,
    }
  }

  // Al darle un pendiente a otra persona, ofrece avisarle por WhatsApp con el enlace al pendiente.
  function avisarPorWhatsApp(nuevo: Pendiente, titulo?: string) {
    const aviso = paraWhatsApp(nuevo)
    if (!aviso) return
    const porWhatsApp = aviso.asignado.telefono ? "¿Le escribes por WhatsApp?" : "¿Le escribes por WhatsApp? Sin número guardado, elegirás el chat."
    toast.success(titulo ?? `Pendiente asignado a ${aviso.asignado.nombre}`, {
      description: `${aviso.enElTablero} ${porWhatsApp}`,
      action: { label: "WhatsApp", onClick: aviso.abrir },
      duration: 15000,
    })
  }

  // El chat y los archivos del detalle avisan cuántos hay, para el contador de la tarjeta.
  const cambiarConteo = useCallback((id: string, campo: "num_comentarios" | "num_archivos" | "num_videos", cantidad: number) => {
    setTarjetas((actuales) =>
      actuales.some((t) => t.id === id && t[campo] !== cantidad)
        ? actuales.map((t) => (t.id === id ? { ...t, [campo]: cantidad } : t))
        : actuales
    )
  }, [])
  const cambiarCantidadComentarios = useCallback((id: string, cantidad: number) => cambiarConteo(id, "num_comentarios", cantidad), [cambiarConteo])
  const cambiarCantidadArchivos = useCallback(
    (id: string, cantidad: number, videos: number) => {
      cambiarConteo(id, "num_archivos", cantidad)
      cambiarConteo(id, "num_videos", videos)
    },
    [cambiarConteo]
  )

  // Vuelve a Por hacer, al final de la cola, con el nuevo responsable; el historial queda en el mismo pendiente.
  async function pasar(perfilId: string, nota: string) {
    if (!pasando) return false
    try {
      const pasado = await api.traspasar(credenciales, pasando.id, perfilId, nota)
      setTarjetas((actuales) => [...actuales.filter((t) => t.id !== pasado.id), aTarjeta(pasado)])
      setPasando(null)
      setError("")
      const nombre = perfilesPorId.get(perfilId)?.nombre ?? "otra persona"
      if (perfilId === usuario?.perfil_id) toast.success(`«${pasado.texto}» volvió a Por hacer contigo`)
      else avisarPorWhatsApp(pasado, `«${pasado.texto}» pasó a ${nombre}`)
      return true
    } catch (err) {
      fallar(err)
      return false
    }
  }

  // Desde el chat: el pedido queda en el pendiente y su mensaje en el chat (que se recarga solo).
  const pedirRevision = useCallback(
    async (id: string, revisores: string[], nota: string) => {
      try {
        const actualizado = await api.pedirRevision(credenciales, id, revisores, nota)
        setTarjetas((actuales) => actuales.map((t) => (t.id === id ? aTarjeta(actualizado) : t)))
        const nombres = unirNombres(revisores.map((revisor) => perfilesPorId.get(revisor)?.nombre ?? "alguien"))
        toast.success(`Le pediste la revisión a ${nombres}`, {
          description: `Lo ${revisores.length > 1 ? "verán" : "verá"} sin leer en «Por revisar» hasta abrirlo, y ahí sigue hasta que lo revise.`,
        })
        return true
      } catch (err) {
        fallar(err)
        return false
      }
    },
    [credenciales, fallar, perfilesPorId]
  )

  // Revisado y no aprobado: vuelve a Haciendo, primero en la columna y marcado hasta que vuelva a Hecho.
  // Un pendiente nuevo a partir de otro: su proyecto, tipo y etiquetas, y en la descripción el enlace al original y lo
  // que hay que hacer. Entra en Por hacer, como cualquier pendiente nuevo.
  // Un pendiente creado con una observación (desde el detalle): entra al tablero como cualquier pendiente nuevo.
  function alCrearDesdeObservacion(
    nuevo: Pendiente & { eligiendoTipo?: boolean },
    original: Pendiente,
    desde: "observacion" | "recomendacion" = "observacion"
  ) {
    setTarjetas((actuales) => [aTarjeta(nuevo), ...actuales])
    if (nuevo.eligiendoTipo) {
      setEligiendoTipo((actuales) => new Set(actuales).add(nuevo.id))
      dejarDeElegir(nuevo.id, 65_000)
    }
    setError("")
    toast.success(`Se creó #${nuevo.numero} con ${desde === "observacion" ? "la observación" : "lo que recomendó la IA"} de #${original.numero}`, {
      action: { label: "Abrir", onClick: () => setAbierto(nuevo.id) },
    })
    avisarPorWhatsApp(nuevo)
  }

  // Una parte nueva, creada en el detalle de su padre: entra al tablero como cualquier pendiente nuevo y el padre se trae otra
  // vez (su avance y, si la parte ya empezó, su estado).
  function alCrearParte(nueva: Pendiente & { eligiendoTipo?: boolean }) {
    setTarjetas((actuales) => [aTarjeta(nueva), ...actuales])
    if (nueva.eligiendoTipo) {
      setEligiendoTipo((actuales) => new Set(actuales).add(nueva.id))
      dejarDeElegir(nueva.id, 65_000)
    }
    setError("")
    recargarPronto()
    avisarPorWhatsApp(nueva)
  }

  async function derivar({ texto, detalle, perfil_id }: Derivado) {
    if (!derivando) return false
    const original = derivando
    const parrafo = (contenido: unknown[]) => ({ type: "paragraph", content: contenido })
    const descripcion = JSON.stringify([
      parrafo([
        { type: "text", text: "A partir de ", styles: {} },
        {
          type: "link",
          href: enlaceDePendiente(original.id),
          content: [{ type: "text", text: `#${original.numero} ${original.texto}`, styles: {} }],
        },
      ]),
      ...detalle
        .split("\n")
        .map((linea) => linea.trim())
        .filter(Boolean)
        .map((linea) => parrafo([{ type: "text", text: linea, styles: {} }])),
    ])
    try {
      const nuevo = await api.crear(credenciales, {
        texto,
        proyecto_id: original.proyecto_id,
        area_id: original.area_id,
        tipo: original.tipo,
        perfil_id,
        etiquetas: original.etiquetas,
        descripcion,
      })
      setTarjetas((actuales) => [aTarjeta(nuevo), ...actuales])
      setDerivando(null)
      setError("")
      toast.success(`Se creó #${nuevo.numero} a partir de #${original.numero}`, {
        action: { label: "Abrir", onClick: () => setAbierto(nuevo.id) },
      })
      avisarPorWhatsApp(nuevo)
      return true
    } catch (err) {
      fallar(err)
      return false
    }
  }

  async function rebotar(nota: string) {
    if (!rebotando) return false
    try {
      const rebotado = await api.rebotar(credenciales, rebotando.id, nota)
      setTarjetas((actuales) => [aTarjeta(rebotado), ...actuales.filter((t) => t.id !== rebotado.id)])
      setRebotando(null)
      setError("")
      const responsable = rebotado.perfil_id ? perfilesPorId.get(rebotado.perfil_id) : undefined
      toast.success(`«${rebotado.texto}» volvió a Haciendo`, {
        description: responsable ? `Rebotado: ${responsable.nombre} recibe el aviso.` : "Rebotado: queda primero en Haciendo.",
      })
      return true
    } catch (err) {
      fallar(err)
      return false
    }
  }

  // Al pasar a Hecho algo a su cargo, dos segundos después pregunta si ya van tres seguidos sin un mensaje final en el chat
  // (lo decide el servidor): entonces le recuerda dejar la evidencia.
  const revisarEvidencia = useCallback(
    (tarjeta: Pendiente) => {
      if (!usuario?.perfil_id || tarjeta.perfil_id !== usuario.perfil_id) return
      const espera = window.setTimeout(async () => {
        esperasEvidencia.current.delete(espera)
        try {
          const evidencia = await api.evidencia(credenciales, tarjeta.id)
          if (evidencia.recordar) setRecordatorio({ pendiente: { id: tarjeta.id, texto: tarjeta.texto }, evidencia })
        } catch {
          // Es solo un recordatorio: si no se pudo preguntar, no se interrumpe a nadie.
        }
      }, ESPERA_EVIDENCIA_MS)
      esperasEvidencia.current.add(espera)
    },
    [credenciales, usuario?.perfil_id]
  )

  function escribirEvidencia(id: string) {
    setRecordatorio(null)
    setChatEnfocado((antes) => ({ id, vez: (antes?.vez ?? 0) + 1 }))
    setAbierto(id)
  }

  // El cambio se ve al instante; la respuesta trae además el resumen de la descripción para la tarjeta.
  // Al dárselo a otra persona va al final de la cola de su columna, igual que en el servidor.
  const loEsperan = (id: string) => ultimas.current.some((t) => t.espera_a.some((espera) => espera.id === id))
  const cambiarPendiente = useCallback(
    async (id: string, cambios: CambiosPendiente) => {
      // Lo que espera llega del servidor, con el número de cada uno y si está hecho.
      const { descripcion: _descripcion, espera_a: _esperas, ...enLaTarjeta } = cambios
      const fecha = (t: Tarjeta) =>
        cambios.estado && cambios.estado !== t.estado
          ? cambios.estado === "hecho"
            ? { hecho_en: new Date().toISOString(), ...SIN_REBOTE }
            : { hecho_en: null }
          : {}
      setTarjetas((actuales) => {
        const antes = actuales.find((t) => t.id === id)
        if (!antes) return actuales
        const despues = aTarjeta({ ...antes, ...enLaTarjeta, ...fecha(antes) })
        const asignado = Boolean(cambios.perfil_id) && cambios.perfil_id !== antes.perfil_id
        return asignado ? [...actuales.filter((t) => t.id !== id), despues] : actuales.map((t) => (t.id === id ? despues : t))
      })
      const terminado = cambios.estado === "hecho" && ultimas.current.find((t) => t.id === id)?.estado !== "hecho"
      try {
        const actualizado = await api.actualizar(credenciales, id, cambios)
        setTarjetas((actuales) => actuales.map((t) => (t.id === id ? aTarjeta(actualizado) : t)))
        if (terminado) revisarEvidencia(actualizado)
        // Al moverse una parte, su padre puede pasar solo a Haciendo, y lo que otros esperaban puede estar listo: se trae como quedó.
        if (actualizado.padre_id || "padre_id" in cambios || (cambios.estado && loEsperan(id))) recargarPronto()
        return actualizado
      } catch (err) {
        // Como aviso: el panel del detalle tapa el tablero, y la recarga borra su error.
        if (esNoAutorizado(err)) onSalir()
        else toast.error(mensajeDeError(err))
        recargar()
        return null
      }
    },
    [credenciales, onSalir, recargar, recargarPronto, revisarEvidencia]
  )

  // El check de un pendiente hecho: se ve al instante y lo confirma el servidor.
  const aprobar = useCallback(
    async (id: string, aprueba: boolean) => {
      const yo = usuario?.perfil_id
      if (!yo) return
      setTarjetas((actuales) =>
        actuales.map((t) => {
          if (t.id !== id) return t
          const otras = t.aprobaciones.filter((perfilId) => perfilId !== yo)
          // Aprobarlo cierra el pedido de revisión que tuviera.
          const revisiones = aprueba ? t.revisiones.filter((r) => r.revisor_id !== yo) : t.revisiones
          return { ...t, aprobaciones: aprueba ? [...otras, yo] : otras, revisiones }
        })
      )
      try {
        const actualizado = await (aprueba ? api.aprobar : api.desaprobar)(credenciales, id)
        setTarjetas((actuales) => actuales.map((t) => (t.id === id ? aTarjeta(actualizado) : t)))
      } catch (err) {
        fallar(err)
        recargar()
      }
    },
    [credenciales, fallar, recargar, usuario?.perfil_id]
  )

  const marcarRevisado = useCallback(
    async (id: string) => {
      try {
        const actualizado = await api.marcarRevisado(credenciales, id)
        setTarjetas((actuales) => actuales.map((t) => (t.id === id ? aTarjeta(actualizado) : t)))
        toast.success("Listo, lo diste por revisado", { description: "A quien te lo pidió le llega el aviso." })
      } catch (err) {
        fallar(err)
        recargar()
      }
    },
    [credenciales, fallar, recargar]
  )

  // Los pendientes que quedaron debajo al abrir otro desde un enlace de su descripción («A partir de #12»), del primero al
  // último. Cerrar el de encima vuelve al de debajo; cerrar el último cierra el panel.
  const [debajo, setDebajo] = useState<string[]>([])
  // Si el panel se cerró por otro lado (al borrar, desde un aviso…), no queda nada debajo.
  if (!abierto && debajo.length > 0) setDebajo([])
  const abrirReferencia = useCallback(
    (id: string) => {
      if (!tarjetas.some((tarjeta) => tarjeta.id === id)) {
        toast.error("Ese pendiente ya no existe o no lo puedes ver.")
        return
      }
      if (abierto && abierto !== id) setDebajo((actuales) => [...actuales, abierto])
      setAbierto(id)
      setChatEnfocado(null)
    },
    [tarjetas, abierto]
  )
  const volverAlDeDebajo = useCallback(() => {
    setAbierto(debajo.at(-1) ?? null)
    setDebajo((actuales) => actuales.slice(0, -1))
  }, [debajo])
  const cerrarDetalle = useCallback(() => {
    if (debajo.length > 0) return volverAlDeDebajo()
    setAbierto(null)
    setChatEnfocado(null)
  }, [debajo, volverAlDeDebajo])
  const pendientesPorNumero = useMemo(() => new Map(tarjetas.map((tarjeta) => [tarjeta.numero, tarjeta])), [tarjetas])
  // El avance de cada padre, contado con sus partes que se ven (así se mueve al instante, sin esperar al servidor).
  const avanceDePadres = useMemo(() => {
    const avances = new Map<string, Avance>()
    for (const tarjeta of tarjetas) {
      if (!tarjeta.padre_id) continue
      const avance = avances.get(tarjeta.padre_id) ?? { total: 0, hechas: 0 }
      avances.set(tarjeta.padre_id, { total: avance.total + 1, hechas: avance.hechas + (tarjeta.estado === "hecho" ? 1 : 0) })
    }
    return avances
  }, [tarjetas])
  // Las funcionalidades con los filtros del tablero: por persona y urgentes cuentan también sus partes.
  const funcionalidades = useMemo(() => {
    const urgente = (t: Tarjeta) => t.urgente_en !== null && t.column !== "hecho"
    return enAlcance.filter((padre) => {
      if (padre.partes_total === 0 && !partesPorPadre.has(padre.id)) return false
      const todas = [padre, ...(partesPorPadre.get(padre.id) ?? [])]
      return todas.some(conPersona) && (!soloUrgentes || todas.some(urgente))
    })
  }, [enAlcance, partesPorPadre, conPersona, soloUrgentes])
  // Los que no son de ninguna funcionalidad (o es una que no se ve) también salen en esa vista.
  const sueltos = useMemo(() => {
    const ids = new Set(tarjetas.map((tarjeta) => tarjeta.id))
    return coinciden.filter((t) => !(t.padre_id && ids.has(t.padre_id)) && t.partes_total === 0 && !partesPorPadre.has(t.id))
  }, [tarjetas, coinciden, partesPorPadre])
  const funcionalidadAbierta = funcionalidad ? (tarjetas.find((tarjeta) => tarjeta.id === funcionalidad) ?? null) : null
  const enTablero = vista === "tablero"
  const tarjetaArrastrada = arrastrada ? tarjetas.find((tarjeta) => tarjeta.id === arrastrada) : undefined
  const arrastradaPuedeSerParte = tarjetaArrastrada !== undefined && puedeSerParte(tarjetaArrastrada, partesPorPadre.has(tarjetaArrastrada.id))
  const pendienteDebajo = debajo.length > 0 ? (tarjetas.find((tarjeta) => tarjeta.id === debajo.at(-1)) ?? null) : null

  async function borrar(tarjeta: Pendiente) {
    if (abierto === tarjeta.id) setAbierto(null)
    setTarjetas((actuales) => actuales.filter((t) => t.id !== tarjeta.id))
    try {
      await api.borrar(credenciales, tarjeta.id)
    } catch (err) {
      fallar(err)
      recargar()
    }
  }

  // Borra los hechos que se ven (con un filtro activo, solo los de ese filtro).
  async function borrarHechos() {
    const ids = new Set(hechosVisibles.map((tarjeta) => tarjeta.id))
    if (abierto && ids.has(abierto)) setAbierto(null)
    setTarjetas((actuales) => actuales.filter((t) => !ids.has(t.id)))
    try {
      await Promise.all([...ids].map((id) => api.borrar(credenciales, id)))
    } catch (err) {
      fallar(err)
      recargar()
    }
  }

  const crearProyecto = useCallback(
    async (datos: { nombre: string; organizacion_id: string | null }) => {
      try {
        const nuevo = await api.proyectos.crear(credenciales, datos)
        setCatalogo((actual) => conProyecto(actual, nuevo))
        setError("")
        return nuevo
      } catch (err) {
        fallar(err)
        return null
      }
    },
    [credenciales, fallar]
  )

  const crearEtiqueta = useCallback(
    async (nombre: string) => {
      try {
        const nueva = await api.etiquetas.crear(credenciales, { nombre })
        setEtiquetas((actuales) => [...actuales, nueva])
        setError("")
        return nueva
      } catch (err) {
        fallar(err)
        return null
      }
    },
    [credenciales, fallar]
  )

  // Se quita de todo el tablero.
  const borrarEtiqueta = useCallback(
    async (etiqueta: Etiqueta) => {
      setEtiquetas((actuales) => actuales.filter((e) => e.id !== etiqueta.id))
      setTarjetas((actuales) =>
        actuales.map((t) => (t.etiquetas.includes(etiqueta.id) ? { ...t, etiquetas: t.etiquetas.filter((id) => id !== etiqueta.id) } : t))
      )
      try {
        await api.etiquetas.borrar(credenciales, etiqueta.id)
      } catch (err) {
        fallar(err)
        recargar()
      }
    },
    [credenciales, fallar, recargar]
  )

  // Con la ventana del navegador si la ofrece; si no (Safari, Firefox…), los pasos para hacerlo a mano.
  async function instalarApp() {
    const resultado = await instalar()
    if (resultado === null) setVentana("instalar")
    else if (resultado === "accepted") toast.success("Listo: el tablero quedó instalado", { description: "Ábrelo desde el Dock, el Launchpad o el menú Inicio." })
  }

  // Lo que crea la IA entra en su orden: arriba del tablero lo que no tiene responsable, y al final de su cola lo asignado.
  function agregarCreados(nuevos: Pendiente[]) {
    if (nuevos.length === 1) return alCrear(nuevos[0])
    ponerNuevos(nuevos)
    toast.success(`Se crearon ${nuevos.length} pendientes`)
  }

  async function crearPerfil(datos: Parameters<typeof api.perfiles.crear>[1]) {
    try {
      const nuevo = await api.perfiles.crear(credenciales, datos)
      setPerfiles((actuales) => [...actuales, nuevo])
      return null
    } catch (err) {
      if (esNoAutorizado(err)) onSalir()
      return mensajeDeError(err)
    }
  }

  // En un perfil ajeno los datos van antes que la contraseña: con contraseña ya solo lo edita esa persona.
  // En el propio, la contraseña va primero y las credenciales guardadas se rehacen para seguir dentro.
  async function actualizarPerfil(perfil: Perfil, { contrasena, ...datos }: CambiosPerfil) {
    const esYo = perfil.id === usuario?.perfil_id
    let actuales = credenciales
    try {
      let actualizado = perfil
      // El teléfono se compara por sus dígitos, que es como lo guarda el servidor.
      const comparable = (campo: string, valor: string | null) =>
        campo === "color" ? valor?.toUpperCase() : campo === "telefono" ? (valor ?? "").replace(/\D/g, "").replace(/^00/, "") || null : valor
      const cambios = Object.fromEntries(
        Object.entries(datos).filter(
          ([campo, valor]) => comparable(campo, valor) !== comparable(campo, perfil[campo as keyof Perfil] as string | null)
        )
      )
      const guardarDatos = async () => {
        if (Object.keys(cambios).length) actualizado = await api.perfiles.actualizar(actuales, perfil.id, cambios)
      }
      if (!esYo) await guardarDatos()
      if (contrasena) {
        actualizado = await api.perfiles.ponerContrasena(actuales, perfil.id, contrasena)
        if (esYo) actuales = crearCredenciales(partesDe(actuales).usuario, contrasena)
      }
      if (esYo) await guardarDatos()
      if (esYo && (contrasena || cambios.nombre)) actuales = crearCredenciales(actualizado.nombre, partesDe(actuales).contrasena)
      setPerfiles((lista) => lista.map((p) => (p.id === perfil.id ? actualizado : p)))
      return null
    } catch (err) {
      if (esNoAutorizado(err)) onSalir()
      return mensajeDeError(err)
    } finally {
      if (actuales !== credenciales) onCredenciales(actuales)
    }
  }

  async function borrarPerfil(perfil: Perfil) {
    try {
      await api.perfiles.borrar(credenciales, perfil.id)
      if (perfil.id === usuario?.perfil_id) {
        onSalir()
        return null
      }
      setPerfiles((actuales) => actuales.filter((p) => p.id !== perfil.id))
      setTarjetas((actuales) =>
        actuales.map((t) =>
          t.perfil_id === perfil.id || t.revisores.includes(perfil.id)
            ? { ...t, perfil_id: t.perfil_id === perfil.id ? null : t.perfil_id, revisores: t.revisores.filter((id) => id !== perfil.id) }
            : t
        )
      )
      setFiltroPerfiles((actuales) => actuales.filter((id) => id !== perfil.id))
      if (responsable === perfil.id) setResponsable(NADIE)
      return null
    } catch (err) {
      if (esNoAutorizado(err)) onSalir()
      return mensajeDeError(err)
    }
  }

  // El tablero nunca tiene todo (los hechos viejos no están): su nuevo orden se acomoda en la lista completa.
  // Lo que cambia de columna anota (o borra) cuándo se terminó y, si llega a Hecho, deja de estar rebotado, como hará el servidor.
  function cambiarTablero(nuevas: Tarjeta[]) {
    const columnaAntes = new Map(ultimas.current.map((tarjeta) => [tarjeta.id, tarjeta.column]))
    const momento = new Date().toISOString()
    const conFecha = nuevas.map((tarjeta) =>
      columnaAntes.get(tarjeta.id) === tarjeta.column
        ? tarjeta
        : tarjeta.column === "hecho"
          ? { ...tarjeta, hecho_en: momento, ...SIN_REBOTE }
          : { ...tarjeta, hecho_en: null }
    )
    const todas = mezclar(ultimas.current, conFecha)
    ultimas.current = todas
    setTarjetas(todas)
  }

  // Empieza con lo que tenga el buscador de Hecho.
  function abrirHechosAnteriores() {
    setBusquedaHechos(busquedas.hecho ?? "")
    setHechosAbiertos(true)
  }

  function alEmpezarArrastre(event: DragStartEvent) {
    setArrastrada(String(event.active.id))
    arrastrando.current = true
    ordenAlEmpezar.current = firmaDelOrden(ultimas.current)
    tarjetasAlEmpezar.current = ultimas.current.map((tarjeta) => ({ ...tarjeta }))
    columnasAlEmpezar.current = new Map(ultimas.current.map((tarjeta) => [tarjeta.id, tarjeta.column]))
  }

  // Hacerlo parte de una funcionalidad al soltarlo en ella; sigue en su estado.
  async function hacerParte(id: string, padreId: string) {
    const antes = ultimas.current.find((tarjeta) => tarjeta.id === id)
    const padre = ultimas.current.find((tarjeta) => tarjeta.id === padreId)
    if (!antes || !padre || antes.padre_id === padreId) return
    const hecho = await cambiarPendiente(id, { padre_id: padreId })
    if (!hecho) return
    toast.success(`#${hecho.numero} ahora es parte de «${padre.texto}».`, {
      action: { label: "Deshacer", onClick: () => cambiarPendiente(id, { padre_id: antes.padre_id }) },
    })
  }
  // Acomodar las partes de una funcionalidad: se ve al instante. Con esperas, además cada una espera a la anterior.
  async function ordenarPartesDe(padreId: string, ids: string[], esperas: boolean) {
    setTarjetas((actuales) => actuales.map((tarjeta) => (ids.includes(tarjeta.id) ? { ...tarjeta, orden_parte: ids.indexOf(tarjeta.id) + 1 } : tarjeta)))
    try {
      const partes = new Map((await api.ponerEnOrden(credenciales, padreId, ids, esperas)).map((parte) => [parte.id, aTarjeta(parte)]))
      setTarjetas((actuales) => actuales.map((tarjeta) => partes.get(tarjeta.id) ?? tarjeta))
    } catch (err) {
      if (esNoAutorizado(err)) onSalir()
      else toast.error(mensajeDeError(err))
      recargar()
    }
  }

  function alSoltar(event: DragEndEvent) {
    const padreId = padreDeZona(event.over?.id)
    if (padreId) {
      arrastrando.current = false
      setArrastrada(null)
      // Al pasar por otra columna ya se había movido ahí: vuelve a la suya.
      ultimas.current = tarjetasAlEmpezar.current
      setTarjetas(tarjetasAlEmpezar.current)
      const pendienteDeRecarga = recargarAlSoltar.current
      recargarAlSoltar.current = false
      hacerParte(String(event.active.id), padreId).then(() => {
        if (pendienteDeRecarga) recargar()
      })
      return
    }
    // Kibo avisa onDragEnd antes de su último onDataChange: se espera un tick para leer el orden final.
    setTimeout(async () => {
      arrastrando.current = false
      setArrastrada(null)
      const finales = ultimas.current
      const pendienteDeRecarga = recargarAlSoltar.current
      recargarAlSoltar.current = false
      if (firmaDelOrden(finales) === ordenAlEmpezar.current) {
        if (pendienteDeRecarga) recargar()
        return
      }
      try {
        const actualizados = await api.ordenar(credenciales, finales.map((tarjeta) => ({ id: tarjeta.id, estado: tarjeta.column as Estado })))
        // Lo que salió de Hecho vuelve a trabajarse (sin aprobaciones ni pedidos); lo que llegó con revisores ya tiene los pedidos y su mensaje.
        const salieron = new Set(finales.filter((t) => t.column !== "hecho" && columnasAlEmpezar.current.get(t.id) === "hecho").map((t) => t.id))
        const llegaron = new Set(
          finales.filter((t) => t.column === "hecho" && columnasAlEmpezar.current.get(t.id) !== "hecho" && t.revisores.length > 0).map((t) => t.id)
        )
        if (salieron.size > 0 || llegaron.size > 0) {
          const porId = new Map(actualizados.map((p) => [p.id, p]))
          setTarjetas((actuales) =>
            actuales.map((t) => {
              if (salieron.has(t.id)) return { ...t, aprobaciones: [], revisiones: [] }
              const nuevo = llegaron.has(t.id) ? porId.get(t.id) : undefined
              return nuevo ? { ...t, revisiones: nuevo.revisiones, num_comentarios: nuevo.num_comentarios } : t
            })
          )
        }
        const movioUnaParte = finales.some((t) => (t.padre_id || loEsperan(t.id)) && t.column !== columnasAlEmpezar.current.get(t.id))
        if (pendienteDeRecarga || movioUnaParte) recargar()
        for (const tarjeta of finales) {
          if (tarjeta.column === "hecho" && columnasAlEmpezar.current.get(tarjeta.id) !== "hecho") revisarEvidencia(tarjeta)
        }
      } catch (err) {
        fallar(err)
        recargar()
      }
    })
  }

  // Lo que necesitan el buzón en grande y la barra de abajo.
  const delBuzon = {
    credenciales,
    yo: usuario?.perfil_id ?? "",
    perfiles,
    perfilesPorId,
    areas,
    conversaciones,
    onMarcarLeida: marcarConversacionLeida,
    onRecargar: recargarBuzon,
    referencias: {
      porNumero: pendientesPorNumero,
      perfilesPorId,
      catalogo,
      onAbrir: (id: string) => {
        setVentana(null)
        setAbierto(id)
        setChatEnfocado(null)
      },
    },
    onSalir,
  }


  return (
    <AreasDeTipos.Provider value={areas}>
    <div className="min-h-svh bg-background text-foreground">
      <header className="border-b">
        <div className="mx-auto flex max-w-[100rem] items-center gap-1.5 px-4 py-4 max-[379px]:px-3 sm:gap-3 md:px-6 lg:px-10">
          <span className="mr-1 flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary sm:size-10 text-primary-foreground shadow-[0_0_22px_-2px] shadow-primary/60">
            <ClipboardList className="size-5" />
          </span>
          {/* En los celulares más angostos el título queda solo para lectores de pantalla: el logo ya lo dice. */}
          <h1 className="min-w-0 truncate text-lg font-bold tracking-tight max-[459px]:sr-only sm:text-2xl">Pendientes</h1>
          {!cargando && (
            <span className="hidden shrink-0 rounded-full bg-muted px-3 py-1 text-sm whitespace-nowrap text-muted-foreground sm:inline">
              {abiertos} {abiertos === 1 ? "abierto" : "abiertos"}
            </span>
          )}
          {/* Cómo conectar Claude o ChatGPT al tablero (el servidor MCP). */}
          <Button variant="outline" size="sm" className="hidden shrink-0 sm:inline-flex" onClick={() => setVentana("mcp")} title="Conectar Claude o ChatGPT">
            <Plug /> MCP
          </Button>
          <EstadoConexion />
          {/* Hasta pantallas de laptop solo quedan los íconos y la cuenta; lo demás va en el menú de la cuenta. */}
          <div className="ml-auto flex shrink-0 items-center gap-1">
            <div className="hidden items-center gap-1 lg:flex">
              {/* Solo cuando el navegador puede instalarlo con un clic; si no, queda en el menú de la cuenta. */}
              {instalacion.directa && !instalacion.instalada && (
                <Button variant="ghost" onClick={instalarApp}>
                  <MonitorDown /> Instalar
                </Button>
              )}
              <Button variant="ghost" onClick={() => setVentana("proyectos")}>
                <FolderKanban /> Proyectos
              </Button>
              <Button variant="ghost" onClick={() => setVentana("perfiles")}>
                <Users /> Perfiles
              </Button>
              <Button variant="ghost" onClick={() => setVentana("actividad")}>
                <History /> Actividad
              </Button>
              <Button variant="ghost" onClick={() => setVentana("memoria")} title="Lo que todos (y las IAs) deben saber">
                <BrainCircuit /> Memoria
              </Button>
              <Button variant="ghost" onClick={() => setVentana("checklists")} title="Lo que alguien hace todos los días, con sus casillas">
                <CalendarCheck /> Checklists
              </Button>
              {usuario?.notas && (
                <Button asChild variant="ghost">
                  <a href="/pendientes/notas">
                    <NotebookPen /> Notas
                  </a>
                </Button>
              )}
              <Button asChild variant="ghost">
                <a href="/" aria-label="Timer">
                  <Timer /> <span className="hidden lg:inline">Timer</span>
                </a>
              </Button>
            </div>
            {usuario?.perfil_id && (
              <MisPendientes
                abierto={ventana === "mis-pendientes"}
                onAbiertoChange={(siguiente) => setVentana(siguiente ? "mis-pendientes" : null)}
                pendientes={misPorHacer}
                proyectosPorId={proyectosPorId}
                organizacionesPorId={organizacionesPorId}
                onAbrir={abrirPendiente}
              />
            )}
            {usuario && (
              <Equipo
                credenciales={credenciales}
                yo={usuario.perfil_id}
                perfiles={perfiles}
                tituloDe={tituloDe}
                siguiendo={siguiendo}
                onSeguir={seguir}
              />
            )}
            {usuario?.perfil_id && (
              <PorRevisar
                abierto={ventana === "por-revisar"}
                onAbiertoChange={(siguiente) => setVentana(siguiente ? "por-revisar" : null)}
                pendientes={tarjetas}
                yo={usuario.perfil_id}
                perfilesPorId={perfilesPorId}
                onAbrir={abrirPendiente}
              />
            )}
            <Button
              variant="ghost"
              className="px-2.5"
              onClick={() => setVentana("buscar")}
              aria-label="Buscar pendientes"
              title="Buscar pendientes (⌘K)"
            >
              <Search /> <span className="hidden 2xl:inline">Buscar</span>
            </Button>
            <Button
              variant="ghost"
              className="relative px-2.5"
              onClick={() => setVentana("anuncios")}
              aria-label={anunciosSinLeer ? `Anuncios: ${anunciosSinLeer} sin leer` : "Anuncios"}
              title="Anuncios del equipo"
            >
              <Megaphone /> <span className="hidden 2xl:inline">Anuncios</span>
              {anunciosSinLeer > 0 && (
                <span className="absolute top-1 right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] leading-none font-semibold text-primary-foreground tabular-nums">
                  {anunciosSinLeer > 9 ? "9+" : anunciosSinLeer}
                </span>
              )}
            </Button>
            {usuario?.perfil_id && (
              <Notificaciones
                abierto={ventana === "avisos"}
                onAbiertoChange={(siguiente) => setVentana(siguiente ? "avisos" : null)}
                credenciales={credenciales}
                yo={usuario.perfil_id}
                perfilesPorId={perfilesPorId}
                abribles={abribles}
                pendienteAbierto={abierto}
                onAbrir={abrirPendiente}
                onAnuncios={() => setVentana("anuncios")}
                onNovedades={recargarPronto}
                onSinLeer={(lista) => setSinLeer(new Map(lista.map((pendiente) => [pendiente.pendiente_id, pendiente])))}
                onSalir={onSalir}
              />
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" className="gap-2 px-2" aria-label={`Cuenta: ${usuario?.nombre ?? ""}`}>
                  {miPerfil ? <PerfilAvatar perfil={miPerfil} size="sm" /> : <UsersRound />}
                  <span className="hidden max-w-32 truncate md:inline">{usuario?.nombre}</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-56">
                <DropdownMenuLabel className="font-normal text-muted-foreground">
                  {usuario?.perfil_id ? `Entraste como ${usuario.nombre}` : "Entraste con la cuenta del equipo"}
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem className="sm:hidden" onSelect={() => setVentana("mcp")}>
                  <Plug /> Conectar Claude o ChatGPT
                </DropdownMenuItem>
                <DropdownMenuItem className="lg:hidden" onSelect={() => setVentana("proyectos")}>
                  <FolderKanban /> Proyectos
                </DropdownMenuItem>
                <DropdownMenuItem className="lg:hidden" onSelect={() => setVentana("perfiles")}>
                  <Users /> Perfiles
                </DropdownMenuItem>
                <DropdownMenuItem className="lg:hidden" onSelect={() => setVentana("actividad")}>
                  <History /> Actividad
                </DropdownMenuItem>
                <DropdownMenuItem className="lg:hidden" onSelect={() => setVentana("memoria")}>
                  <BrainCircuit /> Memoria
                </DropdownMenuItem>
                <DropdownMenuItem className="lg:hidden" onSelect={() => setVentana("checklists")}>
                  <CalendarCheck /> Checklists
                </DropdownMenuItem>
                {usuario?.notas && (
                  <DropdownMenuItem className="lg:hidden" asChild>
                    <a href="/pendientes/notas">
                      <NotebookPen /> Notas
                    </a>
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem className="lg:hidden" asChild>
                  <a href="/">
                    <Timer /> Timer
                  </a>
                </DropdownMenuItem>
                <DropdownMenuSeparator className="lg:hidden" />
                <DropdownMenuItem onSelect={() => setVentana("areas")}>
                  <LayoutGrid /> Áreas del equipo
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setVentana("ia")}>
                  <Sparkles /> Inteligencia artificial
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setVentana("apariencia")}>
                  <Type /> Apariencia
                </DropdownMenuItem>
                {usuario?.avisos_por_correo && (
                  <DropdownMenuCheckboxItem
                    checked={usuario.avisos_por_correo.activo}
                    disabled={!usuario.avisos_por_correo.correo}
                    onCheckedChange={(activo) => cambiarAvisosPorCorreo(activo === true)}
                  >
                    <Mail />
                    <span className="flex min-w-0 flex-col">
                      Avisos por correo
                      <span className="truncate text-xs text-muted-foreground">
                        {usuario.avisos_por_correo.correo ? "Lo que no viste, a las 9 a. m. cada 2 días" : "Pon tu correo en Perfiles"}
                      </span>
                    </span>
                  </DropdownMenuCheckboxItem>
                )}
                <DropdownMenuCheckboxItem checked={verCursores} onCheckedChange={(ver) => cambiarVerCursores(ver === true)}>
                  <MousePointer2 />
                  <span className="flex min-w-0 flex-col">
                    Cursores del equipo
                    <span className="truncate text-xs text-muted-foreground">Por dónde va el mouse de los demás</span>
                  </span>
                </DropdownMenuCheckboxItem>
                {!instalacion.instalada && (
                  <DropdownMenuItem onSelect={instalarApp}>
                    <MonitorDown /> Instalar en el escritorio
                  </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={onSalir}>
                  <LogOut /> Salir
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </header>

      {/* Abajo queda lugar para la barra del buzón. */}
      <main className="mx-auto flex max-w-[100rem] flex-col gap-5 px-4 pt-5 pb-24 md:px-6 md:pt-6 lg:px-10">
        {!cargando && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div role="group" aria-label="Cómo ver los pendientes" className="flex w-fit gap-1 rounded-lg bg-muted p-1">
            <Button size="sm" variant={enTablero ? "secondary" : "ghost"} className={cn(enTablero && "bg-background shadow-xs")} aria-pressed={enTablero} onClick={() => setVista("tablero")}>
              <LayoutGrid /> Tablero
            </Button>
            <Button
              size="sm"
              variant={enTablero ? "ghost" : "secondary"}
              className={cn(!enTablero && "bg-background shadow-xs")}
              aria-pressed={!enTablero}
              onClick={() => {
                // Siempre empieza en la lista, también al volver desde el tablero.
                setFuncionalidad(null)
                setVista("funcionalidades")
              }}
            >
              <ListTree /> Funcionalidades <Contador valor={funcionalidades.length} />
            </Button>
          </div>
          {enTablero && partesPorPadre.size > 0 && (
            <label
              className="flex h-10 w-fit cursor-pointer items-center gap-2.5 px-1 text-sm font-medium select-none max-sm:order-last"
              title={agrupado ? "Una tarjeta por funcionalidad, con sus partes adentro. Apágalo para ver cada parte con su propia tarjeta" : "Cada parte tiene su propia tarjeta. Enciéndelo para juntarlas en la de su funcionalidad"}
            >
              <Switch checked={agrupado} onCheckedChange={setAgrupado} />
              Agrupar por funcionalidad
            </label>
          )}
          {enTablero && (
            <Button className="ml-auto h-10 px-4 max-sm:size-10 max-sm:px-0" aria-label="Crear pendiente" aria-keyshortcuts="C" title="Crear pendiente (C)" onClick={() => abrirCrear()}>
              <Plus /> <span className="max-sm:hidden">Crear pendiente</span>
              <kbd aria-hidden className="rounded border border-primary-foreground/40 px-1.5 font-sans text-xs leading-5 max-lg:hidden">C</kbd>
            </Button>
          )}
          </div>
        )}

        {usuario && usuario.perfil_id === null && !sinAvisoEquipo && (
          <div className="flex items-start gap-3 rounded-xl border border-primary/30 bg-primary/10 px-4 py-3 text-sm">
            <Info className="mt-0.5 size-4 shrink-0 text-primary" />
            <p className="m-0 flex-1">
              Entraste con la cuenta del equipo, así que solo ves lo compartido. Ponle contraseña a tu perfil en{" "}
              <strong className="font-medium">Perfiles</strong> y entra con tu nombre para tener organizaciones privadas.
            </p>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label="Cerrar aviso"
              onClick={() => {
                setSinAvisoEquipo(true)
                try {
                  localStorage.setItem(AVISO_EQUIPO, "1")
                } catch {
                  // Sin almacenamiento el aviso vuelve a salir al recargar.
                }
              }}
            >
              <X />
            </Button>
          </div>
        )}

        <AnunciosFijados anuncios={anunciosFijados} areasPorId={areasPorId} onAbrir={() => setVentana("anuncios")} />

        {(enTablero || !funcionalidadAbierta) && (perfiles.length > 0 || hayCatalogo || etiquetas.length > 0) && (
          // Comprimidos, los filtros quedan en una línea con lo elegido: «Desarrollo › Mayugo › Junior, Kenny».
          <Collapsible open={!compacto} onOpenChange={(abierto) => setCompacto(!abierto)} className="flex flex-col gap-2.5">
            {compacto && (
              <div className="flex min-w-0">
                <CollapsibleTrigger asChild>
                  <Filtro activo={filtrando || areasFiltradas.length > 0} aria-pressed={undefined} aria-label="Mostrar los filtros" className="max-w-full">
                    <Filter />
                    <span className="flex min-w-0 items-center gap-1.5 truncate">
                      {migas.map((miga, i) => (
                        <Fragment key={miga.clave}>
                          {i > 0 && <ChevronRight className="shrink-0 text-muted-foreground" />}
                          <span className={cn("truncate", miga.elegido ? "text-foreground" : "font-normal text-muted-foreground")}>{miga.texto}</span>
                        </Fragment>
                      ))}
                    </span>
                    <Contador valor={visibles.length} />
                    <ChevronDown className="text-muted-foreground" />
                  </Filtro>
                </CollapsibleTrigger>
              </div>
            )}
            <CollapsibleContent className="flex flex-col gap-3">
              <div className={cn("flex flex-wrap items-end gap-x-6 gap-y-1", hayCatalogo && "border-b max-sm:border-b-0")}>
                {hayCatalogo && (
                  <PestanasDeOrganizacion
                    opciones={grupos.flatMap(({ organizacion, proyectos }) => {
                      const clave = organizacion?.id ?? SIN_ORGANIZACION
                      const cantidad = porOrganizacion.get(clave) ?? 0
                      // "Sin organización" solo sale si tiene algo.
                      return organizacion || cantidad > 0 || proyectos.length > 0 ? [{ clave, organizacion, cantidad }] : []
                    })}
                    elegidas={organizacionesFiltradas}
                    total={recientes.length}
                    onSolo={(clave) => verOrganizaciones(clave === null ? [] : [clave])}
                    onAlternar={(clave) => verOrganizaciones(alternar(organizacionesFiltradas, clave))}
                  />
                )}
                <FilaDeFiltros aria-label="Más filtros" className={cn("gap-1 sm:pb-0.5", hayCatalogo && "sm:ml-auto")}>
                  {areas.length > 0 && (
                    <MenuDeAreas
                      areas={areas}
                      elegidas={areasFiltradas}
                      cantidades={porArea}
                      total={sinArchivar.length}
                      claveSinArea={SIN_AREA}
                      mias={misAreas}
                      onElegir={elegirArea}
                      onAdministrar={() => setVentana("areas")}
                    />
                  )}
                  {(tiposEnUso.length > 0 || etiquetas.length > 0) && (
                    <FiltroMarca
                      valor={marcaFiltrada}
                      onCambiar={setFiltroMarca}
                      tipos={tiposEnUso}
                      etiquetas={etiquetasOrdenadas}
                      porTipo={porTipo}
                      porEtiqueta={porEtiqueta}
                      total={paraMarcas.length}
                    />
                  )}
                  {(urgentesEnAlcance > 0 || soloUrgentes) && (
                    <Filtro activo={soloUrgentes} onClick={() => setSoloUrgentes(!soloUrgentes)} className="text-destructive hover:text-destructive">
                      <Siren /> Urgentes <Contador valor={urgentesEnAlcance} />
                    </Filtro>
                  )}
                  {filtrando && (
                    <Button variant="ghost" className="h-9 px-2.5 text-primary" onClick={limpiarFiltros}>
                      Limpiar filtros
                    </Button>
                  )}
                  {botonComprimir}
                </FilaDeFiltros>
              </div>
              <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
                {proyectosDelFiltro.length > 0 && (
                  <FilaDeFiltros aria-label="Filtrar por proyecto">
                    <Pildora activa={proyectosFiltrados.length === 0} onClick={() => filtrarPorProyecto(null)}>
                      Todos
                    </Pildora>
                    {proyectosDelFiltro.map((proyecto) => (
                      <Pildora key={proyecto.id} activa={proyectosFiltrados.includes(proyecto.id)} onClick={() => filtrarPorProyecto(proyecto.id)}>
                        {proyectosFiltrados.includes(proyecto.id) && <Check />}
                        {organizacionesFiltradas.length > 1 && (
                          <span className="text-muted-foreground">{organizacionesPorId.get(proyecto.organizacion_id ?? "")?.nombre ?? "Sin organización"} ›</span>
                        )}
                        {proyecto.nombre} <span className="text-xs tabular-nums text-muted-foreground">{porProyecto.get(proyecto.id) ?? 0}</span>
                      </Pildora>
                    ))}
                  </FilaDeFiltros>
                )}
                {perfiles.length > 0 && (
                  <div className={cn("min-w-0 max-sm:w-full", proyectosDelFiltro.length > 0 && "sm:ml-auto")}>
                    <AvataresDePersonas
                      etiqueta={organizacionDelFiltro ? `Filtrar por persona de ${organizacionDelFiltro.nombre}` : "Filtrar por persona"}
                      // Viendo una o varias áreas: sus personas, y quien tenga algo de ellas aunque no esté.
                      personas={personasDelFiltro.filter(
                        (perfil) => estaEnAreas(perfil.id, areasFiltradas) || asignadosEnAlcance.has(perfil.id) || perfilesFiltrados.includes(perfil.id)
                      )}
                      elegidas={perfilesFiltrados}
                      cantidades={asignadosEnAlcance}
                      claveNadie={NADIE}
                      onAlternar={filtrarPorPerfil}
                    >
                      {organizacionDelFiltro?.compartida && (
                        <InvolucradosMenu
                          organizacion={organizacionDelFiltro}
                          perfiles={perfiles}
                          onCambiar={(miembros) => cambiarInvolucrados(organizacionDelFiltro, miembros)}
                          onNuevoPerfil={() => setVentana("perfiles")}
                          align="end"
                        >
                          <Button
                            variant="ghost"
                            size="icon"
                            className="size-9 shrink-0 rounded-full text-muted-foreground"
                            aria-label={`Agregar o quitar personas de ${organizacionDelFiltro.nombre}`}
                            title={`Agregar o quitar personas de ${organizacionDelFiltro.nombre}`}
                          >
                            <UserPlus />
                          </Button>
                        </InvolucradosMenu>
                      )}
                    </AvataresDePersonas>
                  </div>
                )}
              </div>
            </CollapsibleContent>
          </Collapsible>
        )}

        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}

        {cargando ? (
          <p className="text-sm text-muted-foreground">Cargando…</p>
        ) : !enTablero ? (
          <Funcionalidades
            funcionalidades={funcionalidades}
            sueltos={sueltos}
            partesPorPadre={partesPorPadre}
            abierta={funcionalidadAbierta}
            filtrando={filtrando || areasFiltradas.length > 0}
            catalogo={catalogo}
            perfilesPorId={perfilesPorId}
            ahora={ahora}
            onElegir={setFuncionalidad}
            onAbrir={abrirPendiente}
            onCerrarPadre={(id) => cambiarPendiente(id, { estado: "hecho" })}
            onHacerParte={hacerParte}
            onOrdenar={ordenarPartesDe}
            discusion={(padre) => (
              <ChatPendiente
                credenciales={credenciales}
                pendienteId={padre.id}
                usuario={usuario}
                perfilesPorId={perfilesPorId}
                onCantidad={(cantidad) => cambiarCantidadComentarios(padre.id, cantidad)}
                onSalir={onSalir}
                numComentarios={padre.num_comentarios}
                referencias={{ porNumero: pendientesPorNumero, perfilesPorId, catalogo, onAbrir: abrirReferencia }}
                onDerivar={usuario?.perfil_id ? () => setDerivando(padre) : undefined}
                onCreado={(nuevo) => alCrearDesdeObservacion(nuevo, padre, "recomendacion")}
                onActualizado={(actualizado) => setTarjetas((actuales) => actuales.map((t) => (t.id === actualizado.id ? aTarjeta(actualizado) : t)))}
              />
            )}
          />
        ) : (
          // Cada columna mide al menos 20rem: si no caben las tres, el tablero se desliza de lado. En el celular, una
          // columna casi a pantalla completa (asoma la siguiente) que se acomoda al soltar el dedo.
          <div className="-mx-4 snap-x snap-proximity overflow-x-auto scroll-px-4 px-4 pb-2 sm:mx-0 sm:px-0">
            <KanbanProvider
              className="auto-cols-[minmax(20rem,1fr)] gap-5 max-sm:auto-cols-[85%] max-sm:gap-3 [&>*]:snap-start"
              columns={COLUMNAS}
              data={enColumnas}
              onDataChange={cambiarTablero}
              onDragStart={alEmpezarArrastre}
              onDragEnd={alSoltar}
              collisionDetection={colision}
            >
              {(columna) => {
                const cantidad = visibles.filter((tarjeta) => tarjeta.column === columna.id).length
                const busqueda = busquedas[columna.id] ?? ""
                const buscando = busqueda.trim() !== ""
                const enLista = enColumnas.filter((tarjeta) => tarjeta.column === columna.id)
                const archivadosAbajo = columna.id === "hecho" ? archivadosEnColumna.length : 0
                const enPantalla = buscando ? enLista.length - archivadosAbajo : cantidad
                const buscar = (texto: string) => setBusquedas((actuales) => ({ ...actuales, [columna.id]: texto }))
                const Icono = ICONOS[columna.id]
                return (
                  <KanbanBoard
                    id={columna.id}
                    key={columna.id}
                    seguir={`columna:${columna.id}`}
                    // Cada columna se tiñe con su color: el fondo apenas, el encabezado un poco más.
                    style={{ "--tono": columna.color } as CSSProperties}
                    className="min-h-[28rem] divide-y-0 rounded-none border-[color-mix(in_oklab,var(--tono)_20%,var(--color-border))] bg-[color-mix(in_oklab,var(--tono)_4%,var(--color-columna))] text-sm shadow-none"
                  >
                    <KanbanHeader className="flex items-center gap-2.5 bg-[color-mix(in_oklab,var(--tono)_10%,transparent)] py-3 pr-2 pl-4">
                      <span className="size-2.5 shrink-0 rounded-full bg-(--tono)" />
                      <Icono className="size-4.5 shrink-0 text-foreground/80" />
                      <h2 className="text-sm font-semibold">{columna.name}</h2>
                      <span className="ml-auto rounded-md bg-background/60 px-2 py-0.5 text-xs tabular-nums text-muted-foreground">
                        {buscando ? `${enPantalla} de ${cantidad}` : cantidad}
                      </span>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon-sm" className="text-muted-foreground" aria-label={`Opciones de ${columna.name}`}>
                            <MoreVertical />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent
                          align="end"
                          className="min-w-52"
                          onCloseAutoFocus={(event) => {
                            const despues = alCerrarMenu.current
                            if (!despues) return
                            event.preventDefault()
                            alCerrarMenu.current = null
                            despues()
                          }}
                        >
                          <DropdownMenuItem
                            onSelect={() => {
                              alCerrarMenu.current = () => abrirCrear(columna.id)
                            }}
                          >
                            <Plus /> Crear pendiente aquí
                          </DropdownMenuItem>
                          {columna.id === "hecho" && (
                            <>
                              <DropdownMenuItem
                                onSelect={() => {
                                  alCerrarMenu.current = abrirHechosAnteriores
                                }}
                              >
                                <Search /> Buscar en archivados
                              </DropdownMenuItem>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                variant="destructive"
                                disabled={hechosVisibles.length === 0}
                                onSelect={() => {
                                  alCerrarMenu.current = () => setConfirmarLimpieza(true)
                                }}
                              >
                                <Trash2 /> {hechosVisibles.length === 1 ? "Borrar el hecho" : `Borrar los ${hechosVisibles.length} hechos`}
                              </DropdownMenuItem>
                            </>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </KanbanHeader>
                    <div className="px-3 pt-3">
                      <InputGroup className="h-8 bg-background/50">
                        <InputGroupAddon className="pl-2.5">
                          <Search />
                        </InputGroupAddon>
                        <InputGroupInput
                          aria-label={`Buscar en ${columna.name}`}
                          placeholder={`Buscar en ${columna.name}`}
                          value={busqueda}
                          onChange={(event) => buscar(event.target.value)}
                          onKeyDown={(event) => event.key === "Escape" && buscar("")}
                        />
                        {busqueda && (
                          <InputGroupAddon align="inline-end">
                            <InputGroupButton size="icon-xs" aria-label={`Limpiar la búsqueda de ${columna.name}`} onClick={() => buscar("")}>
                              <X />
                            </InputGroupButton>
                          </InputGroupAddon>
                        )}
                      </InputGroup>
                    </div>
                    {cantidad > 0 && enPantalla === 0 && archivadosAbajo === 0 && (
                      <Empty className="m-3 mt-3 w-auto gap-3 rounded-none border border-dashed border-[color-mix(in_oklab,var(--tono)_22%,var(--color-border))] p-6">
                        <EmptyHeader>
                          <EmptyMedia variant="icon">
                            <SearchX />
                          </EmptyMedia>
                          <EmptyTitle className="text-base font-semibold break-all">Nada con «{busqueda.trim()}»</EmptyTitle>
                          <EmptyDescription className="max-w-64 text-sm">Busca por título, descripción, proyecto, persona, tipo o etiqueta.</EmptyDescription>
                        </EmptyHeader>
                        <EmptyContent>
                          <Button variant="outline" size="sm" onClick={() => buscar("")}>
                            <X /> Limpiar búsqueda
                          </Button>
                        </EmptyContent>
                      </Empty>
                    )}
                    {columna.id === "pendiente" && (
                      <NuevaTarjeta
                        inicial={{ proyecto_id: proyectoDelFormulario, perfil_id: responsableDelFormulario === NADIE ? null : responsableDelFormulario }}
                        perfiles={perfiles}
                        catalogo={catalogo}
                        tiposPara={(perfilId) =>
                          tiposDelArea(areas, areaParaNuevos !== undefined ? areaParaNuevos : (areaDePersona(areas, perfilId) ?? areaDePersona(areas, yoId)))
                        }
                        onCrear={crearEnColumna}
                      />
                    )}
                    {cantidad === 0 && archivadosAbajo === 0 && (
                      <Empty className="m-3 w-auto gap-3 rounded-none border border-[color-mix(in_oklab,var(--tono)_22%,var(--color-border))] p-6">
                        <EmptyHeader>
                          <EmptyMedia>
                            <IlustracionColumna estado={columna.id} />
                          </EmptyMedia>
                          <EmptyTitle className="text-lg font-semibold">Nada por aquí</EmptyTitle>
                          <EmptyDescription className="max-w-64 text-sm">{VACIO[columna.id]}</EmptyDescription>
                        </EmptyHeader>
                      </Empty>
                    )}
                    {/* Se ven las 5 primeras; las demás, con scroll dentro de la columna. Al final de Hecho, sus archivados. */}
                    <KanbanCards
                      id={columna.id}
                      visibles={5}
                      className={enLista.length === 0 ? "p-0" : "gap-2.5 p-3"}
                      pie={
                        columna.id === "pendiente" ? (
                          <ChecklistsDeManana
                            checklists={checklistsDeManana.filter((lista) => coincide(lista.titulo, busqueda))}
                            perfiles={perfilesPorId}
                            dia={diaCortoDeChecklist(manana.fecha)}
                            onAbrir={() => setVentana("checklists")}
                          />
                        ) : columna.id === "hecho" && (
                          <ArchivadosAlPie
                            total={archivadosEnBusqueda.length}
                            mostrados={archivadosAbajo}
                            busqueda={busqueda.trim()}
                            vacia={enLista.length === 0}
                            onMostrarMas={mostrarMasArchivados}
                            onOcultar={() => setArchivadosMostrados(0)}
                          />
                        )
                      }
                    >
                      {(tarjeta: Tarjeta) => {
                        const perfil = tarjeta.perfil_id ? perfilesPorId.get(tarjeta.perfil_id) : null
                        const proyecto = tarjeta.proyecto_id ? proyectosPorId.get(tarjeta.proyecto_id) : null
                        const organizacion = proyecto?.organizacion_id ? organizacionesPorId.get(proyecto.organizacion_id) : null
                        const susEtiquetas = tarjeta.etiquetas.flatMap((id) => etiquetasPorId.get(id) ?? []).sort(porNombre)
                        // Viendo todas las áreas, cada tarjeta dice de cuál es.
                        const suArea = areaFiltrada === null && tarjeta.area_id ? areasPorId.get(tarjeta.area_id) : undefined
                        // El borde toma el color de su tipo; sin tipo, el de su primera etiqueta.
                        const colorBorde = tipoDe(areas, tarjeta.area_id, tarjeta.tipo)?.color ?? susEtiquetas[0]?.color
                        const aviso = sinLeer.get(tarjeta.id)
                        const rebotada = tarjeta.rebotado_en !== null
                        const urgente = tarjeta.urgente_en !== null && tarjeta.estado !== "hecho"
                        const porRevisar = usuario?.perfil_id ? tarjeta.revisiones.find((r) => r.revisor_id === usuario.perfil_id) : undefined
                        return (
                          <Fragment key={tarjeta.id}>
                            {archivadosEnColumna[0]?.id === tarjeta.id && <SeparadorDeArchivados />}
                            <KanbanCard
                              column={columna.id}
                              id={tarjeta.id}
                              name={tarjeta.name}
                              seguir={`tarjeta:${tarjeta.id}`}
                              cardStyle={colorBorde ? ({ "--borde": colorBorde } as CSSProperties) : undefined}
                              className={cn(
                                "relative rounded-none transition-shadow",
                                // Urgente o rebotada: el borde de atención en vez del de su tipo.
                                urgente
                                  ? "bg-destructive/5 ring-2 ring-destructive hover:ring-destructive"
                                  : rebotada
                                  ? "ring-2 ring-destructive/70 hover:ring-destructive"
                                  : colorBorde
                                    ? "ring-(--borde)/70 hover:ring-2 hover:ring-(--borde)"
                                    : "ring-border hover:ring-primary/50",
                                recienCreados.has(tarjeta.id) && "ring-3 ring-primary shadow-lg shadow-primary/25 hover:ring-primary"
                              )}
                            >
                              {(tarjeta.partes_total > 0 || partesPorPadre.has(tarjeta.id)) && (
                                <ZonaHacerParte padreId={tarjeta.id} visible={arrastradaPuedeSerParte && tarjetaArrastrada?.padre_id !== tarjeta.id} />
                              )}
                              <div
                                className="flex flex-col gap-2"
                                onClick={(event) => !arrastrando.current && esClicEnLaTarjeta(event) && setAbierto(tarjeta.id)}
                              >
                                <div className="flex items-start gap-1">
                                  {/* Con el teclado, Enter en la tarjeta la arrastra; este botón abre el detalle. */}
                                  <button
                                    type="button"
                                    className="m-0 flex-1 rounded-sm text-left text-sm font-medium break-words outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                                    aria-label={`Abrir "${tarjeta.texto}"`}
                                    onKeyDown={detener}
                                    onClick={() => !arrastrando.current && setAbierto(tarjeta.id)}
                                  >
                                    <span className="mr-1.5 align-[1px] text-[11px] font-normal tabular-nums text-muted-foreground">
                                      #{tarjeta.numero}
                                    </span>
                                    {tarjeta.tipo ? (
                                      <InsigniaTipo tipo={tarjeta.tipo} areaId={tarjeta.area_id} className="mr-1.5 align-[1px]" />
                                    ) : (
                                      eligiendoTipo.has(tarjeta.id) && <InsigniaEligiendo className="mr-1.5 align-[1px]" />
                                    )}
                                    {tarjeta.texto}
                                  </button>
                                  {/* Avisos sin leer de quien entró; una mención resalta. Se leen al abrir la tarjeta. */}
                                  {aviso && (
                                    <span
                                      role="img"
                                      aria-label={descripcionAviso(aviso)}
                                      title={descripcionAviso(aviso)}
                                      className={cn(
                                        "mt-px flex h-5 shrink-0 items-center gap-0.5 rounded-full px-1.5 text-[11px] leading-none font-semibold tabular-nums",
                                        aviso.menciones > 0 ? "bg-primary text-primary-foreground shadow-sm shadow-primary/40" : "bg-primary/15 text-primary"
                                      )}
                                    >
                                      {aviso.menciones > 0 ? <BellRing className="size-3" /> : <Bell className="size-3" />}
                                      {aviso.menciones > 0 ? "@" : aviso.avisos > 1 && aviso.avisos}
                                    </span>
                                  )}
                                  {/* Te pidieron revisarla: resalta hasta que la abres, y queda hasta que la apruebas o la rebotas. */}
                                  {porRevisar && (
                                    <span
                                      role="img"
                                      aria-label={porRevisar.abierto_en ? "Te pidieron revisarlo" : "Te pidieron revisarlo; sin abrir"}
                                      title={porRevisar.abierto_en ? "Te pidieron revisarlo: apruébalo o rebótalo" : "Te pidieron revisarlo (sin abrir)"}
                                      className={cn(
                                        "mt-px flex h-5 shrink-0 items-center gap-1 rounded-full px-1.5 text-[11px] leading-none font-semibold",
                                        porRevisar.abierto_en ? "bg-primary/15 text-primary" : "bg-primary text-primary-foreground shadow-sm shadow-primary/40"
                                      )}
                                    >
                                      <ScanEye className="size-3" /> Revisar
                                    </span>
                                  )}
                                  {tarjeta.column === "hecho" && (
                                    <Button
                                      variant="ghost"
                                      size="icon-xs"
                                      className="text-muted-foreground hover:text-primary"
                                      aria-label={`Pasar "${tarjeta.texto}" a otra persona`}
                                      title="Pasar a otra persona (vuelve a Por hacer)"
                                      {...noArrastrar}
                                      onClick={() => setPasando(tarjeta)}
                                    >
                                      <Forward />
                                    </Button>
                                  )}
                                  <Button
                                    variant="ghost"
                                    size="icon-xs"
                                    className="text-muted-foreground hover:text-destructive"
                                    aria-label={`Borrar "${tarjeta.texto}"`}
                                    {...noArrastrar}
                                    onClick={() => borrar(tarjeta)}
                                  >
                                    <Trash2 />
                                  </Button>
                                </div>
                                {rebotada && (
                                  <AvisoRebote
                                    compacto
                                    pendiente={tarjeta}
                                    por={tarjeta.rebotado_por ? (perfilesPorId.get(tarjeta.rebotado_por) ?? null) : null}
                                  />
                                )}
                                {tarjeta.resumen && (
                                  <p className="m-0 line-clamp-2 text-xs text-muted-foreground">{tarjeta.resumen}</p>
                                )}
                                {susEtiquetas.length > 0 && (
                                  <div className="flex flex-wrap gap-1">
                                    {susEtiquetas.map((etiqueta) => (
                                      <span
                                        key={etiqueta.id}
                                        className="inline-flex max-w-full items-center gap-1 border px-1.5 py-0.5 text-[11px] leading-none text-muted-foreground"
                                      >
                                        <PuntoEtiqueta etiqueta={etiqueta} className="size-1.5" />
                                        <span className="truncate">{etiqueta.nombre}</span>
                                      </span>
                                    ))}
                                  </div>
                                )}
                                {tarjeta.column === "hecho" && (
                                  <Aprobacion
                                    compacto
                                    pendiente={tarjeta}
                                    perfilesPorId={perfilesPorId}
                                    yo={usuario?.perfil_id ?? null}
                                    onAprobar={(aprueba) => aprobar(tarjeta.id, aprueba)}
                                    onRebotar={() => setRebotando(tarjeta)}
                                    onDerivar={() => setDerivando(tarjeta)}
                                    botonProps={noArrastrar}
                                  />
                                )}
                                <PlazoDeTarjeta pendiente={tarjeta} />
                                {agrupado && partesPorPadre.has(tarjeta.id) && (
                                  <PartesDeTarjeta
                                    padre={tarjeta}
                                    partes={partesPorPadre.get(tarjeta.id)!}
                                    perfilesPorId={perfilesPorId}
                                    yo={yoId}
                                    esDelFiltro={(parte) => perfilesFiltrados.length === 0 || perfilesFiltrados.includes(parte.perfil_id ?? NADIE)}
                                    onAbrir={abrirPendiente}
                                    botonProps={noArrastrar}
                                  />
                                )}
                                <div className="flex min-w-0 items-center gap-2">
                                  {suArea && (
                                    <span
                                      className="inline-flex shrink-0 items-center gap-1 text-[11px] leading-none text-muted-foreground"
                                      title={`Área ${suArea.nombre}`}
                                    >
                                      <span className="size-2 rounded-full" style={{ backgroundColor: suArea.color }} /> {suArea.nombre}
                                    </span>
                                  )}
                                  {proyecto && (
                                    <Badge
                                      variant="secondary"
                                      className="min-w-0 shrink justify-start gap-1.5"
                                      title={organizacion ? `${organizacion.nombre} › ${proyecto.nombre}` : proyecto.nombre}
                                    >
                                      {organizacion ? (
                                        <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: organizacion.color }} />
                                      ) : (
                                        <Folder />
                                      )}
                                      <span className="truncate">
                                        {organizacion && <span className="text-muted-foreground">{organizacion.nombre} › </span>}
                                        {proyecto.nombre}
                                      </span>
                                      {organizacion && !organizacion.compartida && <Lock aria-label="Privado" />}
                                    </Badge>
                                  )}
                                  <MarcasDeTarjeta
                                    pendiente={tarjeta}
                                    horaDeChecklist={tarjeta.checklist_id ? (horaDeChecklists.get(tarjeta.checklist_id) ?? null) : null}
                                  />
                                  {tarjeta.casillas.length > 0 && (
                                    <CasillasDeTarjeta casillas={tarjeta.casillas} incumplido={Boolean(tarjeta.incumplido_en)} />
                                  )}
                                  {!agrupado && avanceDePadres.has(tarjeta.id) && <AvanceDeTarjeta avance={avanceDePadres.get(tarjeta.id)!} />}
                                  {tarjeta.padre_numero !== null && (
                                    <span
                                      className="flex shrink-0 items-center gap-0.5 text-xs text-muted-foreground tabular-nums [&_svg]:size-3.5"
                                      title={`Es parte de #${tarjeta.padre_numero}${pendientesPorNumero.get(tarjeta.padre_numero) ? ` · ${pendientesPorNumero.get(tarjeta.padre_numero)!.texto}` : ""}`}
                                    >
                                      <CornerDownRight /> #{tarjeta.padre_numero}
                                    </span>
                                  )}
                                  {tarjeta.num_comentarios > 0 && (
                                    <span
                                      className="flex items-center gap-1 text-xs text-muted-foreground"
                                      title={tarjeta.num_comentarios === 1 ? "1 mensaje" : `${tarjeta.num_comentarios} mensajes`}
                                    >
                                      <MessageSquare className="size-3.5" /> {tarjeta.num_comentarios}
                                    </span>
                                  )}
                                  {tarjeta.num_observaciones > 0 && (
                                    <span
                                      className="flex items-center gap-1 text-xs text-amber-700 dark:text-amber-400"
                                      title={
                                        tarjeta.num_observaciones === 1
                                          ? "1 observación sin atender: algo que se pidió en el chat después de Hecho"
                                          : `${tarjeta.num_observaciones} observaciones sin atender: lo que se pidió en el chat después de Hecho`
                                      }
                                    >
                                      <MessageSquareWarning className="size-3.5" /> {tarjeta.num_observaciones}
                                    </span>
                                  )}
                                  {tarjeta.num_archivos > 0 && (
                                    <span
                                      className="flex items-center gap-1 text-xs text-muted-foreground"
                                      title={tarjeta.num_archivos === 1 ? "1 archivo" : `${tarjeta.num_archivos} archivos`}
                                    >
                                      <Paperclip className="size-3.5" /> {tarjeta.num_archivos}
                                    </span>
                                  )}
                                  {tarjeta.num_videos > 0 && (
                                    <span
                                      className="flex items-center gap-1 text-xs text-muted-foreground"
                                      title={tarjeta.num_videos === 1 ? "1 video" : `${tarjeta.num_videos} videos`}
                                    >
                                      <Clapperboard className="size-3.5" /> {tarjeta.num_videos}
                                    </span>
                                  )}
                                  {tarjeta.num_imagenes > 0 && (
                                    <span
                                      className="flex items-center gap-1 text-xs text-muted-foreground"
                                      title={tarjeta.num_imagenes === 1 ? "1 imagen" : `${tarjeta.num_imagenes} imágenes`}
                                    >
                                      <ImageIcon className="size-3.5" /> {tarjeta.num_imagenes}
                                    </span>
                                  )}
                                  <span className="ml-auto shrink-0 text-xs tabular-nums text-muted-foreground">
                                    {fecha.format(new Date(tarjeta.creado_en))}
                                  </span>
                                  <DropdownMenu>
                                    <DropdownMenuTrigger asChild>
                                      <button
                                        type="button"
                                        className="rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                        aria-label={perfil ? `Asignado a ${perfil.nombre}; cambiar` : "Asignar a alguien"}
                                        {...noArrastrar}
                                      >
                                        <PerfilAvatar perfil={perfil} size="sm" />
                                      </button>
                                    </DropdownMenuTrigger>
                                    <DropdownMenuContent align="end" className="min-w-44">
                                      <DropdownMenuLabel>Asignar a</DropdownMenuLabel>
                                      <DropdownMenuRadioGroup
                                        value={tarjeta.perfil_id ?? NADIE}
                                        onValueChange={(valor) => cambiarPendiente(tarjeta.id, { perfil_id: valor === NADIE ? null : valor })}
                                      >
                                        {involucrados(perfiles, organizacion, tarjeta.perfil_id).map((opcion) => (
                                          <DropdownMenuRadioItem key={opcion.id} value={opcion.id}>
                                            <PerfilAvatar perfil={opcion} size="sm" /> {opcion.nombre}
                                          </DropdownMenuRadioItem>
                                        ))}
                                        <DropdownMenuSeparator />
                                        <DropdownMenuRadioItem value={NADIE}>
                                          <PerfilAvatar perfil={null} size="sm" /> Sin asignar
                                        </DropdownMenuRadioItem>
                                      </DropdownMenuRadioGroup>
                                    </DropdownMenuContent>
                                  </DropdownMenu>
                                </div>
                              </div>
                            </KanbanCard>
                          </Fragment>
                        )
                      }}
                    </KanbanCards>
                  </KanbanBoard>
                )
              }}
            </KanbanProvider>
          </div>
        )}

        {enTablero && (
          <p className="m-0 flex items-center gap-4 rounded-none border border-dashed px-5 py-4 text-sm text-muted-foreground">
            <Keyboard className="size-6 shrink-0" />
            Arrastra las tarjetas entre columnas. Toca una tarjeta para abrir su detalle: descripción e imágenes (también se pegan con Ctrl+V o ⌘V).
            Empieza con un tipo de su área («fix:», «post:»…) para dárselo; los tipos de cada área se crean en Áreas. Hecho muestra primero lo último terminado; lo de hace más de 2 días se archiva y se ve al final de la columna.
          </p>
        )}
      </main>

      <AlertDialog open={confirmarLimpieza} onOpenChange={setConfirmarLimpieza}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {hechosVisibles.length === 1 ? "¿Borrar el pendiente hecho?" : `¿Borrar los ${hechosVisibles.length} pendientes hechos?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              También se borran sus descripciones e imágenes. {hechosConPartes && "Las partes de una funcionalidad no se borran: quedan como pendientes sueltos. "}
              No se puede deshacer.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={borrarHechos}>
              Sí, borrar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <ProyectosDialog
        abierto={ventana === "proyectos"}
        onAbiertoChange={(siguiente) => setVentana(siguiente ? "proyectos" : null)}
        credenciales={credenciales}
        catalogo={catalogo}
        onCatalogo={setCatalogo}
        perfiles={perfiles}
        usuario={usuario}
        pendientesPorProyecto={porProyecto}
        onSalir={onSalir}
      />
      {/* Se carga al abrirla: el campo de WhatsApp trae las banderas y los formatos de cada país. */}
      {perfilesAbiertos && (
        <Suspense fallback={null}>
          <PerfilesDialog
            credenciales={credenciales}
            abierto={ventana === "perfiles"}
            onAbiertoChange={(siguiente) => setVentana(siguiente ? "perfiles" : null)}
            perfiles={perfiles}
            asignados={asignados}
            usuario={usuario}
            onCrear={crearPerfil}
            onActualizar={actualizarPerfil}
            onBorrar={borrarPerfil}
          />
        </Suspense>
      )}
      <InstalarDialog abierto={ventana === "instalar"} onAbiertoChange={(siguiente) => setVentana(siguiente ? "instalar" : null)} />
      <McpDialog abierto={ventana === "mcp"} onAbiertoChange={(siguiente) => setVentana(siguiente ? "mcp" : null)} />
      <ChecklistsDialog
        credenciales={credenciales}
        abierto={ventana === "checklists"}
        onAbiertoChange={(siguiente) => setVentana(siguiente ? "checklists" : null)}
        perfiles={perfiles}
        areas={areas}
        catalogo={catalogo}
        onCrearProyecto={crearProyecto}
        onAbrirPendiente={setAbierto}
        onSalir={onSalir}
      />
      <MemoriaDialog credenciales={credenciales} abierto={ventana === "memoria"} onAbiertoChange={(siguiente) => setVentana(siguiente ? "memoria" : null)} />
      <AreasDialog
        credenciales={credenciales}
        abierto={ventana === "areas"}
        onAbiertoChange={(siguiente) => setVentana(siguiente ? "areas" : null)}
        areas={areas}
        perfiles={perfiles}
        porArea={porArea}
        onAreas={setAreas}
        onSalir={onSalir}
      />
      {usuario?.perfil_id && ventana !== "anuncios" && (
        <AnunciosSinLeer
          credenciales={credenciales}
          yo={usuario.perfil_id}
          anuncios={anunciosPorLeer}
          areasPorId={areasPorId}
          perfilesPorId={perfilesPorId}
          onAnuncios={setAnuncios}
        />
      )}
      {usuario?.perfil_id && (
        <>
          <BuzonDialog
            abierto={ventana === "buzon"}
            onAbiertoChange={(siguiente) => setVentana(siguiente ? "buzon" : null)}
            elegida={conversacionElegida}
            onElegir={setConversacionElegida}
            {...delBuzon}
          />
          <BarraBuzon barra={barraBuzon} sinLeer={mensajesSinLeer} onVerEnGrande={verBuzonEnGrande} {...delBuzon} />
        </>
      )}
      <AnunciosDialog
        credenciales={credenciales}
        abierto={ventana === "anuncios"}
        onAbiertoChange={(siguiente) => setVentana(siguiente ? "anuncios" : null)}
        anuncios={anuncios}
        onAnuncios={setAnuncios}
        yo={usuario?.perfil_id ?? null}
        areas={areas}
        areaPorDefecto={areaDelFiltro?.id ?? null}
        perfilesPorId={perfilesPorId}
        onSalir={onSalir}
      />
      <AparienciaDialog
        abierto={ventana === "apariencia"}
        onAbiertoChange={(siguiente) => setVentana(siguiente ? "apariencia" : null)}
        credenciales={credenciales}
        actual={apariencia}
        esEquipo={!usuario?.perfil_id}
        onGuardado={(guardada) => {
          setUsuario((antes) => antes && { ...antes, apariencia: guardada })
          toast.success("Apariencia guardada")
        }}
        onSalir={onSalir}
      />
      {iaAbierta && (
        <Suspense fallback={null}>
          <IaDialog
            abierto={ventana === "ia"}
            onAbiertoChange={(siguiente) => {
              if (siguiente) return setVentana("ia")
              setVentana(volverACrear.current ? "crear" : null)
              volverACrear.current = false
            }}
            credenciales={credenciales}
            onGuardado={() => toast.success("IA configurada")}
            onSalir={onSalir}
          />
        </Suspense>
      )}
      {crearAbierto && (
        <Suspense fallback={null}>
          <NuevoPendienteDialog
            abierto={ventana === "crear"}
            onAbiertoChange={(siguiente) => {
              setVentana(siguiente ? "crear" : null)
              if (!siguiente) soltarSinOrganizacion()
            }}
            modo={modoDeCrear}
            onModo={setModoDeCrear}
            credenciales={credenciales}
            catalogo={catalogo}
            perfiles={perfiles}
            areas={areas}
            etiquetas={etiquetas}
            yoId={yoId}
            proyectoId={proyectoDelFormulario}
            onProyecto={(id) => setProyectoId(id ?? SIN_ORGANIZACION)}
            responsableId={responsableDelFormulario === NADIE ? null : responsableDelFormulario}
            onResponsable={(id) => setResponsable(id ?? NADIE)}
            columna={destino}
            onColumna={setDestino}
            areaPorDefecto={areaParaNuevos}
            tipoPorDefecto={tipoDelFiltro}
            etiquetasPorDefecto={etiquetasDelFiltro}
            onCrearProyecto={crearProyecto}
            onCrearEtiqueta={crearEtiqueta}
            onCreado={alCrear}
            onCreadosConIa={agregarCreados}
            onConfigurarIa={() => {
              volverACrear.current = true
              setVentana("ia")
            }}
            onSalir={onSalir}
          />
        </Suspense>
      )}
      <BuscadorPendientes
        abierto={ventana === "buscar"}
        onAbiertoChange={(siguiente) => setVentana(siguiente ? "buscar" : null)}
        credenciales={credenciales}
        organizacionInicial={organizacionFiltrada}
        organizaciones={catalogo.organizaciones}
        hayProyectosSueltos={catalogo.proyectos.some((proyecto) => !proyecto.organizacion_id)}
        proyectosPorId={proyectosPorId}
        perfilesPorId={perfilesPorId}
        onAbrir={abrirPendiente}
      />
      <HechosAnteriores
        abierto={hechosAbiertos}
        onAbiertoChange={setHechosAbiertos}
        busqueda={busquedaHechos}
        onBusquedaChange={setBusquedaHechos}
        pendientes={archivadosVisibles}
        filtrando={filtrando}
        perfilesPorId={perfilesPorId}
        etiquetasPorId={etiquetasPorId}
        etiquetaDeProyecto={etiquetaDeProyecto}
        onAbrir={abrirPendiente}
      />
      <ActividadSheet
        credenciales={credenciales}
        abierto={ventana === "actividad"}
        onAbiertoChange={(siguiente) => setVentana(siguiente ? "actividad" : null)}
        yo={usuario?.perfil_id ?? null}
        abribles={abribles}
        onAbrir={abrirPendiente}
        onSalir={onSalir}
      />
      <RebotarDialog
        pendiente={rebotando}
        responsable={rebotando?.perfil_id ? (perfilesPorId.get(rebotando.perfil_id) ?? null) : null}
        onCerrar={() => setRebotando(null)}
        onRebotar={rebotar}
      />
      <DerivarDialog
        pendiente={derivando}
        personas={derivando ? involucrados(perfiles, organizacionDe(catalogo, derivando.proyecto_id), derivando.perfil_id) : []}
        onCerrar={() => setDerivando(null)}
        onCrear={derivar}
      />
      <PasarDialog
        pendiente={pasando}
        personas={pasando ? involucrados(perfiles, organizacionDe(catalogo, pasando.proyecto_id)) : []}
        onCerrar={() => setPasando(null)}
        onPasar={pasar}
      />
      <Reproductor />
      <DetallePendiente
        credenciales={credenciales}
        pendiente={pendienteAbierto}
        usuario={usuario}
        perfiles={perfiles}
        catalogo={catalogo}
        areas={areas}
        etiquetas={etiquetas}
        onCrearProyecto={crearProyecto}
        onCrearEtiqueta={crearEtiqueta}
        onBorrarEtiqueta={borrarEtiqueta}
        onCambiar={cambiarPendiente}
        onActualizado={(actualizado) => {
          setTarjetas((actuales) => actuales.map((t) => (t.id === actualizado.id ? aTarjeta(actualizado) : t)))
          if (actualizado.padre_id) recargarPronto()
        }}
        onCantidadComentarios={cambiarCantidadComentarios}
        onCantidadArchivos={cambiarCantidadArchivos}
        onPasar={setPasando}
        onRebotar={setRebotando}
        onDerivar={setDerivando}
        onCreadoDesdeObservacion={alCrearDesdeObservacion}
        onParteCreada={alCrearParte}
        onOrdenarPartes={ordenarPartesDe}
        onPedirRevision={pedirRevision}
        onMarcarRevisado={marcarRevisado}
        onAbrirPendiente={setAbierto}
        onAbrirReferencia={abrirReferencia}
        pendientesPorNumero={pendientesPorNumero}
        debajo={pendienteDebajo}
        onVolver={volverAlDeDebajo}
        onAprobar={aprobar}
        onBorrar={borrar}
        onCerrar={cerrarDetalle}
        onSalir={onSalir}
        enfocarChat={chatEnfocado && chatEnfocado.id === abierto ? chatEnfocado.vez : 0}
        pestanaSeguida={siguiendo && lugarSeguido?.lugar === "pendiente" ? (lugarSeguido.seccion === "historial" ? "historial" : "chat") : undefined}
        onPestana={setPestanaDetalle}
      />
      {usuario && <Cursores lugar={miLugar} perfilesPorId={perfilesPorId} siguiendo={siguiendo} />}
      {seguido && (
        <Siguiendo
          perfil={seguido}
          donde={lugarSeguido ? describirLugar(lugarSeguido, tituloDe) : "Conectando…"}
          onDejar={() => setSiguiendo(null)}
        />
      )}
      <RecordatorioEvidencia
        recordatorio={recordatorio}
        yo={miPerfil ?? null}
        otro={otroDelEquipo}
        onEscribir={escribirEvidencia}
        onCerrar={() => setRecordatorio(null)}
      />
    </div>
    </AreasDeTipos.Provider>
  )
}
