import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react"
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Bell,
  BellOff,
  Check,
  CheckCheck,
  ChevronDown,
  EyeOff,
  Inbox,
  Lightbulb,
  ListPlus,
  LogOut,
  MessageSquarePlus,
  MoreVertical,
  Paperclip,
  Pencil,
  Reply,
  Search,
  SendHorizontal,
  Trash2,
  UserPlus,
  UsersRound,
  X,
} from "lucide-react"
import { toast } from "sonner"
import { cn } from "cn"

import { AdjuntosDeMensaje, VistaPreviaAdjuntos } from "@/components/adjuntos-buzon"
import { esImagenVisible } from "@/components/archivos"
import { PerfilAvatar } from "@/components/perfil-avatar"
import { ReferenciaPendiente, NUMERO_DE_PENDIENTE, type Referencias } from "@/components/referencia-pendiente"
import { TextoConFormato } from "@/components/texto-con-formato"
import { VisorImagenes } from "@/components/visor-imagenes"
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
import { Button } from "@/components/ui/button"
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { fechaCompleta } from "@/lib/actividad"
import {
  api,
  esNoAutorizado,
  mensajeDeError,
  urlDeArchivoDelBuzon,
  type Area,
  type CambiosConversacion,
  type Conversacion,
  type MensajeBuzon,
  type Perfil,
} from "@/lib/api"
import { comprimirImagen } from "@/lib/comprimir-imagen"
import { traeArchivos } from "@/lib/archivos"
import { MAX_ADJUNTOS, abrirDelBuzon, nombreDeConversacion, nuevoAdjunto, otroDe, soltarAdjuntos, type Adjunto } from "@/lib/buzon"
import { avisarEnEstaPestana, useCambios } from "@/lib/cambios"
import { sinFormato } from "@/lib/formato"
import { ultimaConexion, useEquipo } from "@/lib/presencia"

const MAX_MENSAJE = 4000
const MAX_TITULO = 120
const NINGUNA = "ninguna"
const NADIE = "nadie"

type Pestana = "mensajes" | "sugerencias"
type Modo = "ver" | "mensaje" | "sugerencia"

const hora = new Intl.DateTimeFormat("es", { hour: "numeric", minute: "2-digit" })
const diaMes = new Intl.DateTimeFormat("es", { day: "numeric", month: "short" })
const diaLargo = new Intl.DateTimeFormat("es", { weekday: "long", day: "numeric", month: "long" })
const inicioDelDia = (fecha: Date) => new Date(fecha.getFullYear(), fecha.getMonth(), fecha.getDate()).getTime()
const DIA_MS = 24 * 60 * 60_000

// En la lista: la hora si fue hoy, «ayer», o el día.
function cuandoCorto(iso: string) {
  const fecha = new Date(iso)
  const dias = Math.round((inicioDelDia(new Date()) - inicioDelDia(fecha)) / DIA_MS)
  if (dias <= 0) return hora.format(fecha)
  if (dias === 1) return "ayer"
  return diaMes.format(fecha).replace(".", "")
}

// El separador entre días de una conversación.
function nombreDelDia(iso: string) {
  const dias = Math.round((inicioDelDia(new Date()) - inicioDelDia(new Date(iso))) / DIA_MS)
  if (dias <= 0) return "Hoy"
  if (dias === 1) return "Ayer"
  return diaLargo.format(new Date(iso))
}

const ESTADOS: Record<NonNullable<Conversacion["estado"]>, { texto: string; clase: string }> = {
  abierta: { texto: "Sin respuesta", clase: "bg-amber-500/15 text-amber-700 dark:text-amber-300" },
  respondida: { texto: "Respondida", clase: "bg-primary/10 text-primary" },
  cerrada: { texto: "Cerrada", clase: "bg-muted text-muted-foreground" },
}

// Los enlaces y «#12» de un mensaje.
function formatear(texto: string, mio: boolean, referencias: Referencias) {
  const patron = new RegExp(`(https?:\\/\\/[^\\s]+)|${NUMERO_DE_PENDIENTE}`, "giu")
  const partes: ReactNode[] = []
  let desde = 0
  for (const encontrado of texto.matchAll(patron)) {
    partes.push(texto.slice(desde, encontrado.index))
    const [completo, enlace, numero] = encontrado
    const referido = numero !== undefined ? referencias.porNumero.get(Number(numero)) : undefined
    if (enlace) {
      partes.push(
        <a key={encontrado.index} href={enlace} target="_blank" rel="noopener noreferrer" className="break-all underline underline-offset-2">
          {enlace}
        </a>
      )
    } else if (referido) {
      partes.push(<ReferenciaPendiente key={encontrado.index} pendiente={referido} texto={completo} mio={mio} referencias={referencias} />)
    } else {
      partes.push(completo)
    }
    desde = encontrado.index + completo.length
  }
  partes.push(texto.slice(desde))
  return partes
}

// El ícono de una conversación: la otra persona, o un círculo para un grupo o una sugerencia.
function IconoConversacion({ conversacion, yo, perfilesPorId, enLinea }: { conversacion: Conversacion; yo: string; perfilesPorId: Map<string, Perfil>; enLinea?: boolean }) {
  if (conversacion.tipo === "directa") {
    const otro = otroDe(conversacion, yo)
    return (
      <span className="relative shrink-0">
        <PerfilAvatar perfil={otro ? perfilesPorId.get(otro) : null} size="default" />
        {enLinea && <span className="absolute right-0 bottom-0 size-2.5 rounded-full bg-emerald-500 ring-2 ring-popover" aria-label="En línea" />}
      </span>
    )
  }
  const Icono = conversacion.tipo === "grupo" ? UsersRound : Lightbulb
  return (
    <span
      className={cn(
        "flex size-8 shrink-0 items-center justify-center rounded-full",
        conversacion.tipo === "grupo" ? "bg-primary/10 text-primary" : "bg-amber-500/15 text-amber-700 dark:text-amber-300"
      )}
    >
      <Icono className="size-4" />
    </span>
  )
}

type Props = {
  abierto: boolean
  onAbiertoChange: (abierto: boolean) => void
  credenciales: string
  yo: string
  perfiles: Perfil[]
  perfilesPorId: Map<string, Perfil>
  areas: Area[]
  conversaciones: Conversacion[]
  // La conversación que se está viendo (la eligen la lista, un aviso o el enlace ?buzon=).
  elegida: string | null
  onElegir: (id: string | null) => void
  onMarcarLeida: (id: string) => void
  onRecargar: () => void
  referencias: Referencias
  onSalir: () => void
}

// El buzón: a la izquierda las conversaciones (mensajes y sugerencias, cada cosa en su pestaña), a la derecha la elegida o
// lo que se está escribiendo. En el celular se ve una cosa a la vez.
export function BuzonDialog(props: Props) {
  const { abierto, onAbiertoChange } = props
  return (
    <Dialog open={abierto} onOpenChange={onAbiertoChange}>
      <DialogContent
        showCloseButton={false}
        className="flex h-[min(46rem,92svh)] flex-col gap-0 overflow-hidden p-0 max-sm:h-svh max-sm:max-w-full max-sm:rounded-none sm:max-w-5xl"
      >
        <DialogTitle className="sr-only">Buzón</DialogTitle>
        <DialogDescription className="sr-only">Mensajes privados con el equipo y sugerencias.</DialogDescription>
        {abierto && <Buzon {...props} />}
      </DialogContent>
    </Dialog>
  )
}

function Buzon({
  onAbiertoChange,
  credenciales,
  yo,
  perfiles,
  perfilesPorId,
  areas,
  conversaciones,
  elegida,
  onElegir,
  onMarcarLeida,
  onRecargar,
  referencias,
  onSalir,
}: Props) {
  const [modo, setModo] = useState<Modo>("ver")
  const [pestana, setPestana] = useState<Pestana>(() =>
    conversaciones.find((c) => c.id === elegida)?.tipo === "sugerencia" ? "sugerencias" : "mensajes"
  )
  const [busqueda, setBusqueda] = useState("")
  const [verArchivadas, setVerArchivadas] = useState(false)
  const equipo = useEquipo(credenciales)
  const actual = conversaciones.find((c) => c.id === elegida) ?? null
  // Si la elegida es de la otra pestaña (por un aviso o un enlace), se va a esa pestaña.
  const pestanaDeLaElegida = actual ? (actual.tipo === "sugerencia" ? "sugerencias" : "mensajes") : null
  const [pestanaVista, setPestanaVista] = useState(pestanaDeLaElegida)
  if (pestanaDeLaElegida !== pestanaVista) {
    setPestanaVista(pestanaDeLaElegida)
    if (pestanaDeLaElegida) setPestana(pestanaDeLaElegida)
  }

  const personas = useMemo(() => perfiles.filter((perfil) => perfil.tipo === "persona" && perfil.id !== yo), [perfiles, yo])
  const deLaPestana = conversaciones.filter((c) => (pestana === "sugerencias") === (c.tipo === "sugerencia"))
  const buscada = busqueda.trim().toLocaleLowerCase("es")
  const coincide = (c: Conversacion) =>
    !buscada ||
    nombreDeConversacion(c, yo, perfilesPorId).toLocaleLowerCase("es").includes(buscada) ||
    (c.ultimo?.texto.toLocaleLowerCase("es").includes(buscada) ?? false)
  const visibles = deLaPestana.filter((c) => !c.archivada && coincide(c))
  const archivadas = deLaPestana.filter((c) => c.archivada && coincide(c))
  const sinLeerEn = (tipo: Pestana) =>
    conversaciones.filter((c) => (tipo === "sugerencias") === (c.tipo === "sugerencia") && c.sin_leer > 0 && !c.silenciada).length

  const elegir = (id: string) => {
    setModo("ver")
    onElegir(id)
  }
  const creada = (conversacion: Conversacion) => {
    setModo("ver")
    setPestana(conversacion.tipo === "sugerencia" ? "sugerencias" : "mensajes")
    onElegir(conversacion.id)
    avisarEnEstaPestana({ tipo: "buzon", conversacion_id: conversacion.id })
  }
  const volver = () => {
    setModo("ver")
    onElegir(null)
  }
  const enDerecha = modo !== "ver" || Boolean(actual)

  const fila = (c: Conversacion) => {
    const nombre = nombreDeConversacion(c, yo, perfilesPorId)
    const otro = otroDe(c, yo)
    const ultimo = c.ultimo
    const sinLeer = c.sin_leer > 0
    return (
      <li key={c.id}>
        <button
          type="button"
          onClick={() => elegir(c.id)}
          aria-current={c.id === elegida ? "true" : undefined}
          className={cn(
            "flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50",
            c.id === elegida && "bg-accent"
          )}
        >
          <IconoConversacion conversacion={c} yo={yo} perfilesPorId={perfilesPorId} enLinea={Boolean(otro && equipo.get(otro)?.en_linea)} />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="flex items-center gap-1.5">
              <span className={cn("truncate", sinLeer ? "font-semibold" : "font-medium")}>{nombre}</span>
              {c.tipo === "sugerencia" && c.anonima && <EyeOff className="size-3 shrink-0 text-muted-foreground" aria-label="Anónima" />}
              {c.silenciada && <BellOff className="size-3 shrink-0 text-muted-foreground" aria-label="Silenciada" />}
              <span className={cn("ml-auto shrink-0 text-xs", sinLeer ? "font-medium text-primary" : "text-muted-foreground")}>
                {cuandoCorto(c.ultimo_en)}
              </span>
            </span>
            <span className="flex items-center gap-1.5">
              <span className={cn("truncate text-xs", sinLeer ? "text-foreground" : "text-muted-foreground")}>
                {ultimo
                  ? `${ultimo.tipo === "aviso" ? `${ultimo.autor} ` : ultimo.mio ? "Tú: " : c.tipo === "directa" ? "" : `${ultimo.autor}: `}${sinFormato(ultimo.texto)}`
                  : "Sin mensajes todavía"}
              </span>
              {c.tipo === "sugerencia" && c.estado && (
                <span className={cn("ml-auto shrink-0 rounded-full px-1.5 py-px text-[10px] font-medium", ESTADOS[c.estado].clase)}>
                  {c.mia ? "Tuya" : ESTADOS[c.estado].texto}
                </span>
              )}
              {sinLeer && (
                <span
                  className={cn(
                    "flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full px-1 text-[10px] font-semibold tabular-nums",
                    c.tipo === "sugerencia" && c.estado ? "" : "ml-auto",
                    c.silenciada ? "bg-muted-foreground/30 text-foreground" : "bg-primary text-primary-foreground"
                  )}
                >
                  {c.sin_leer > 99 ? "99+" : c.sin_leer}
                </span>
              )}
            </span>
          </span>
        </button>
      </li>
    )
  }

  return (
    <div className="flex min-h-0 flex-1">
      <aside className={cn("flex min-h-0 w-full flex-col border-r sm:w-80 sm:shrink-0", enDerecha && "max-sm:hidden")}>
        <div className="flex items-center gap-2 border-b px-3 py-2.5">
          <Inbox className="size-4 text-muted-foreground" />
          <h2 className="font-heading text-base font-semibold">Buzón</h2>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" className="ml-auto">
                <MessageSquarePlus /> Nuevo <ChevronDown />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => setModo("mensaje")}>
                <MessageSquarePlus /> Mensaje a alguien o a un grupo
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setModo("sugerencia")}>
                <Lightbulb /> Sugerencia (puede ser anónima)
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button variant="ghost" size="icon-sm" onClick={() => onAbiertoChange(false)} aria-label="Cerrar el buzón" className="sm:hidden">
            <X />
          </Button>
        </div>
        <div className="flex gap-1 px-3 pt-2.5" role="tablist" aria-label="Qué ver">
          {(["mensajes", "sugerencias"] as const).map((tipo) => (
            <button
              key={tipo}
              type="button"
              role="tab"
              aria-selected={pestana === tipo}
              onClick={() => setPestana(tipo)}
              className={cn(
                "flex flex-1 items-center justify-center gap-1.5 rounded-md px-2 py-1 text-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                pestana === tipo ? "bg-secondary text-secondary-foreground" : "text-muted-foreground hover:bg-accent"
              )}
            >
              {tipo === "mensajes" ? "Mensajes" : "Sugerencias"}
              {sinLeerEn(tipo) > 0 && (
                <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold text-primary-foreground">
                  {sinLeerEn(tipo)}
                </span>
              )}
            </button>
          ))}
        </div>
        <div className="relative px-3 py-2">
          <Search className="pointer-events-none absolute top-1/2 left-5 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={busqueda} onChange={(event) => setBusqueda(event.target.value)} placeholder="Buscar" aria-label="Buscar en el buzón" className="h-8 pl-7" />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">
          {visibles.length > 0 ? (
            <ul className="m-0 flex list-none flex-col p-0">{visibles.map(fila)}</ul>
          ) : (
            <p className="px-3 py-6 text-center text-sm text-muted-foreground">
              {buscada
                ? "Nada coincide con la búsqueda."
                : pestana === "mensajes"
                  ? "Todavía no tienes mensajes. Escríbele a alguien con «Nuevo»."
                  : "No hay sugerencias. Deja una con «Nuevo»: puede ser anónima."}
            </p>
          )}
          {archivadas.length > 0 && (
            <div className="mt-2 border-t pt-2">
              <button
                type="button"
                onClick={() => setVerArchivadas((ver) => !ver)}
                className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-xs font-medium text-muted-foreground hover:bg-accent"
                aria-expanded={verArchivadas}
              >
                <Archive className="size-3.5" /> Archivadas ({archivadas.length})
                <ChevronDown className={cn("ml-auto size-3.5 transition-transform", verArchivadas && "rotate-180")} />
              </button>
              {verArchivadas && <ul className="m-0 flex list-none flex-col p-0">{archivadas.map(fila)}</ul>}
            </div>
          )}
        </div>
      </aside>
      <section className={cn("relative flex min-h-0 min-w-0 flex-1 flex-col", !enDerecha && "max-sm:hidden")}>
        {modo === "mensaje" ? (
          <NuevoMensaje credenciales={credenciales} personas={personas} onVolver={volver} onCreada={creada} onCerrar={() => onAbiertoChange(false)} />
        ) : modo === "sugerencia" ? (
          <NuevaSugerencia
            credenciales={credenciales}
            personas={personas}
            areas={areas}
            onVolver={volver}
            onCreada={creada}
            onCerrar={() => onAbiertoChange(false)}
          />
        ) : actual ? (
          <VistaConversacion
            key={actual.id}
            credenciales={credenciales}
            yo={yo}
            resumen={actual}
            personas={personas}
            perfilesPorId={perfilesPorId}
            areas={areas}
            enLinea={equipo}
            referencias={referencias}
            onVolver={volver}
            onCerrar={() => onAbiertoChange(false)}
            onMarcarLeida={onMarcarLeida}
            onRecargar={onRecargar}
            onSalir={onSalir}
          />
        ) : (
          <div className="relative flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center text-muted-foreground">
            <Button variant="ghost" size="icon-sm" onClick={() => onAbiertoChange(false)} aria-label="Cerrar el buzón" className="absolute top-2 right-2">
              <X />
            </Button>
            <Inbox className="size-10 opacity-40" />
            <p className="max-w-xs text-sm">
              Elige una conversación, o empieza una con <strong className="text-foreground">Nuevo</strong>: un mensaje privado a alguien, a un grupo,
              o una sugerencia para un área.
            </p>
          </div>
        )}
      </section>
    </div>
  )
}

// La barra de arriba de lo que se ve a la derecha: volver a la lista (en el celular), su título y sus acciones.
function Encabezado({ onVolver, onCerrar, children, acciones }: { onVolver: () => void; onCerrar: () => void; children: ReactNode; acciones?: ReactNode }) {
  return (
    <div className="flex min-h-14 items-center gap-2 border-b px-3 py-2">
      <Button variant="ghost" size="icon-sm" onClick={onVolver} aria-label="Volver a la lista" className="sm:hidden">
        <ArrowLeft />
      </Button>
      <div className="flex min-w-0 flex-1 items-center gap-2.5">{children}</div>
      {acciones}
      <Button variant="ghost" size="icon-sm" onClick={onCerrar} aria-label="Cerrar el buzón">
        <X />
      </Button>
    </div>
  )
}

// Elegir personas: una lista con buscador, las elegidas marcadas.
function ElegirPersonas({ personas, elegidas, onCambiar, vacio = "No hay nadie con ese nombre." }: { personas: Perfil[]; elegidas: string[]; onCambiar: (ids: string[]) => void; vacio?: string }) {
  return (
    <Command className="rounded-lg border">
      <CommandInput placeholder="Buscar a alguien…" />
      <CommandList className="max-h-56">
        <CommandEmpty>{vacio}</CommandEmpty>
        <CommandGroup>
          {personas.map((perfil) => {
            const elegida = elegidas.includes(perfil.id)
            return (
              <CommandItem
                key={perfil.id}
                value={`${perfil.nombre} ${perfil.id}`}
                onSelect={() => onCambiar(elegida ? elegidas.filter((id) => id !== perfil.id) : [...elegidas, perfil.id])}
              >
                <PerfilAvatar perfil={perfil} size="sm" />
                <span className="flex-1 truncate">{perfil.nombre}</span>
                {elegida && <Check className="text-primary" />}
              </CommandItem>
            )
          })}
        </CommandGroup>
      </CommandList>
    </Command>
  )
}

function Elegidas({ ids, personas, onQuitar }: { ids: string[]; personas: Perfil[]; onQuitar: (id: string) => void }) {
  if (ids.length === 0) return null
  return (
    <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0" aria-label="Elegidas">
      {ids.map((id) => {
        const perfil = personas.find((p) => p.id === id)
        return (
          <li key={id} className="flex items-center gap-1 rounded-full bg-secondary py-0.5 pr-1 pl-0.5 text-xs font-medium">
            <PerfilAvatar perfil={perfil} size="xs" />
            {perfil?.nombre ?? "Alguien"}
            <button type="button" onClick={() => onQuitar(id)} className="rounded-full p-0.5 hover:bg-foreground/10" aria-label={`Quitar a ${perfil?.nombre ?? "alguien"}`}>
              <X className="size-3" />
            </button>
          </li>
        )
      })}
    </ul>
  )
}

function NuevoMensaje({
  credenciales,
  personas,
  onVolver,
  onCreada,
  onCerrar,
}: {
  credenciales: string
  personas: Perfil[]
  onVolver: () => void
  onCreada: (conversacion: Conversacion) => void
  onCerrar: () => void
}) {
  const [para, setPara] = useState<string[]>([])
  const [grupo, setGrupo] = useState("")
  const [texto, setTexto] = useState("")
  const [enviando, setEnviando] = useState(false)
  const esGrupo = para.length > 1
  const listo = para.length > 0 && (!esGrupo || grupo.trim()) && texto.length <= MAX_MENSAJE

  async function enviar(event?: FormEvent) {
    event?.preventDefault()
    if (!listo || enviando) return
    setEnviando(true)
    try {
      const limpio = texto.trim()
      const conversacion = await api.buzon.crear(
        credenciales,
        esGrupo
          ? { tipo: "grupo", titulo: grupo.trim(), miembros: para, ...(limpio && { texto: limpio }) }
          : { tipo: "directa", con: para[0], ...(limpio && { texto: limpio }) }
      )
      onCreada(conversacion)
    } catch (error) {
      toast.error(mensajeDeError(error))
      setEnviando(false)
    }
  }

  return (
    <form onSubmit={enviar} className="flex min-h-0 flex-1 flex-col">
      <Encabezado onVolver={onVolver} onCerrar={onCerrar}>
        <MessageSquarePlus className="size-4 text-muted-foreground" />
        <h3 className="font-heading font-semibold">Mensaje nuevo</h3>
      </Encabezado>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
        <div className="flex flex-col gap-2">
          <Label>Para</Label>
          <Elegidas ids={para} personas={personas} onQuitar={(id) => setPara(para.filter((otro) => otro !== id))} />
          <ElegirPersonas personas={personas} elegidas={para} onCambiar={setPara} />
          <p className="text-xs text-muted-foreground">
            {esGrupo ? "Con varias personas se arma un grupo: dale un nombre." : "Solo lo ven ustedes. Elige a varias para armar un grupo."}
          </p>
        </div>
        {esGrupo && (
          <div className="flex flex-col gap-2">
            <Label htmlFor="buzon-grupo">Nombre del grupo</Label>
            <Input id="buzon-grupo" value={grupo} onChange={(event) => setGrupo(event.target.value)} maxLength={MAX_TITULO} placeholder="Lanzamiento de Vendeizi" />
          </div>
        )}
        <div className="flex flex-col gap-2">
          <Label htmlFor="buzon-primer-mensaje">Mensaje</Label>
          <Textarea
            id="buzon-primer-mensaje"
            value={texto}
            onChange={(event) => setTexto(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault()
                void enviar()
              }
            }}
            maxLength={MAX_MENSAJE}
            placeholder={para.length === 1 && !texto ? "Escribe, o ábrela sin mensaje" : "Escribe tu mensaje (#12 enlaza a un pendiente)"}
            className="max-h-48 min-h-20"
          />
        </div>
      </div>
      <div className="flex justify-end gap-2 border-t px-4 py-3">
        <Button type="button" variant="outline" onClick={onVolver}>
          Cancelar
        </Button>
        <Button type="submit" disabled={!listo || enviando}>
          <SendHorizontal /> {texto.trim() ? "Enviar" : "Abrir conversación"}
        </Button>
      </div>
    </form>
  )
}

function NuevaSugerencia({
  credenciales,
  personas,
  areas,
  onVolver,
  onCreada,
  onCerrar,
}: {
  credenciales: string
  personas: Perfil[]
  areas: Area[]
  onVolver: () => void
  onCreada: (conversacion: Conversacion) => void
  onCerrar: () => void
}) {
  const [asunto, setAsunto] = useState("")
  const [texto, setTexto] = useState("")
  const [area, setArea] = useState(NINGUNA)
  const [para, setPara] = useState<string[]>([])
  const [anonima, setAnonima] = useState(false)
  const [eligiendo, setEligiendo] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const listo = asunto.trim() && texto.trim() && (area !== NINGUNA || para.length > 0)

  async function enviar(event: FormEvent) {
    event.preventDefault()
    if (!listo || enviando) return
    setEnviando(true)
    try {
      const conversacion = await api.buzon.crear(credenciales, {
        tipo: "sugerencia",
        titulo: asunto.trim(),
        texto: texto.trim(),
        anonima,
        area_id: area === NINGUNA ? null : area,
        personas: para,
      })
      toast.success(anonima ? "Dejaste la sugerencia, sin tu nombre." : "Dejaste la sugerencia.")
      onCreada(conversacion)
    } catch (error) {
      toast.error(mensajeDeError(error))
      setEnviando(false)
    }
  }

  return (
    <form onSubmit={enviar} className="flex min-h-0 flex-1 flex-col">
      <Encabezado onVolver={onVolver} onCerrar={onCerrar}>
        <Lightbulb className="size-4 text-amber-600" />
        <h3 className="font-heading font-semibold">Sugerencia nueva</h3>
      </Encabezado>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
        <p className="text-sm text-muted-foreground">Una idea, una queja o algo que mejorar. Quienes la reciben te pueden contestar y volverla un pendiente.</p>
        <div className="flex flex-col gap-2">
          <Label htmlFor="sugerencia-asunto">Asunto</Label>
          <Input id="sugerencia-asunto" value={asunto} onChange={(event) => setAsunto(event.target.value)} maxLength={MAX_TITULO} placeholder="Horario flexible los viernes" />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="sugerencia-texto">Tu sugerencia</Label>
          <Textarea id="sugerencia-texto" value={texto} onChange={(event) => setTexto(event.target.value)} maxLength={MAX_MENSAJE} className="max-h-60 min-h-28" />
        </div>
        <div className="flex flex-col gap-2">
          <Label>Para</Label>
          <div className="flex flex-wrap items-center gap-2">
            <Select value={area} onValueChange={setArea}>
              <SelectTrigger aria-label="Para qué área" className="w-48">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NINGUNA}>Ninguna área</SelectItem>
                {areas.map((a) => (
                  <SelectItem key={a.id} value={a.id}>
                    <span className="size-2 rounded-full" style={{ backgroundColor: a.color }} /> {a.nombre}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <span className="text-xs text-muted-foreground">y/o</span>
            <Popover open={eligiendo} onOpenChange={setEligiendo}>
              <PopoverTrigger asChild>
                <Button type="button" variant="outline" size="sm">
                  <UserPlus /> Personas{para.length > 0 && ` (${para.length})`}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-72 p-0" align="start">
                <ElegirPersonas personas={personas} elegidas={para} onCambiar={setPara} />
              </PopoverContent>
            </Popover>
          </div>
          <Elegidas ids={para} personas={personas} onQuitar={(id) => setPara(para.filter((otro) => otro !== id))} />
          <p className="text-xs text-muted-foreground">Le llega a todas las personas del área y a las que elijas.</p>
        </div>
        <label className="flex items-start gap-3 rounded-lg border p-3">
          <Switch checked={anonima} onCheckedChange={setAnonima} className="mt-0.5" />
          <span className="flex flex-col gap-0.5">
            <span className="flex items-center gap-1.5 font-medium">
              <EyeOff className="size-3.5" /> Anónima
            </span>
            <span className="text-xs text-muted-foreground">
              En el tablero nadie verá tu nombre, tampoco en lo que respondas. Tú la verás en tu buzón y podrás seguir la conversación.
            </span>
          </span>
        </label>
      </div>
      <div className="flex justify-end gap-2 border-t px-4 py-3">
        <Button type="button" variant="outline" onClick={onVolver}>
          Cancelar
        </Button>
        <Button type="submit" disabled={!listo || enviando}>
          <SendHorizontal /> Dejar la sugerencia
        </Button>
      </div>
    </form>
  )
}

type Datos = { conversacion: Conversacion; mensajes: MensajeBuzon[]; hay_mas: boolean }

function VistaConversacion({
  credenciales,
  yo,
  resumen,
  personas,
  perfilesPorId,
  areas,
  enLinea,
  referencias,
  onVolver,
  onCerrar,
  onMarcarLeida,
  onRecargar,
  onSalir,
}: {
  credenciales: string
  yo: string
  resumen: Conversacion
  personas: Perfil[]
  perfilesPorId: Map<string, Perfil>
  areas: Area[]
  enLinea: Map<string, { en_linea: boolean; visto_en: string | null }>
  referencias: Referencias
  onVolver: () => void
  onCerrar: () => void
  onMarcarLeida: (id: string) => void
  onRecargar: () => void
  onSalir: () => void
}) {
  const { id } = resumen
  const [datos, setDatos] = useState<Datos | null>(null)
  // Los mensajes más viejos que se fueron cargando al subir (la recarga solo trae los últimos).
  const [anteriores, setAnteriores] = useState<MensajeBuzon[]>([])
  const [hayAnteriores, setHayAnteriores] = useState(false)
  const [texto, setTexto] = useState("")
  const [respondiendo, setRespondiendo] = useState<MensajeBuzon | null>(null)
  const [enviando, setEnviando] = useState(false)
  const [borrando, setBorrando] = useState<MensajeBuzon | null>(null)
  const [saliendo, setSaliendo] = useState(false)
  const [renombrando, setRenombrando] = useState<string | null>(null)
  const [agregando, setAgregando] = useState(false)
  const [volviendoPendiente, setVolviendoPendiente] = useState(false)
  const lista = useRef<HTMLDivElement>(null)
  const pegadoAbajo = useRef(true)
  const campo = useRef<HTMLTextAreaElement>(null)
  // Lo que se va a mandar (con su vista previa) y cuánto lleva subido al enviarlo.
  const [adjuntos, setAdjuntos] = useState<Adjunto[]>([])
  const [avanceDeEnvio, setAvanceDeEnvio] = useState<number | null>(null)
  const [encima, setEncima] = useState(false)
  const [agrandada, setAgrandada] = useState<number | null>(null)
  const selector = useRef<HTMLInputElement>(null)
  const adjuntosVivos = useRef(adjuntos)
  useEffect(() => {
    adjuntosVivos.current = adjuntos
  }, [adjuntos])
  // Al salir de la conversación, las vistas previas se sueltan.
  useEffect(() => () => soltarAdjuntos(adjuntosVivos.current), [])

  const cargar = useCallback(
    () =>
      api.buzon.abrir(credenciales, id).then(
        (nuevos) => {
          setDatos(nuevos)
          setHayAnteriores((antes) => antes || nuevos.hay_mas)
        },
        (error) => {
          if (esNoAutorizado(error)) onSalir()
          else toast.error(mensajeDeError(error))
        }
      ),
    [credenciales, id, onSalir]
  )
  useEffect(() => {
    void cargar()
  }, [cargar])
  useCambios((cambio) => ((cambio.tipo === "buzon" && cambio.conversacion_id === id) || cambio.tipo === "conectado") && cargar())

  // Lo que llegó y se está viendo queda leído (solo si hay algo sin leer: si no, dos que la miran a la vez se avisarían sin fin).
  const conversacion = datos?.conversacion ?? resumen
  const porLeer = conversacion.sin_leer > 0
  useEffect(() => {
    if (!porLeer) return
    const leer = () => document.visibilityState === "visible" && onMarcarLeida(id)
    leer()
    document.addEventListener("visibilitychange", leer)
    return () => document.removeEventListener("visibilitychange", leer)
  }, [porLeer, id, onMarcarLeida])

  const mensajes = useMemo(() => {
    const ultimos = datos?.mensajes ?? []
    const ids = new Set(ultimos.map((m) => m.id))
    return [...anteriores.filter((m) => !ids.has(m.id)), ...ultimos]
  }, [anteriores, datos])

  // Abajo de todo al abrir y cuando llega algo, salvo que uno haya subido a leer lo anterior.
  const ultimoId = mensajes.at(-1)?.id
  useLayoutEffect(() => {
    const elemento = lista.current
    if (elemento && pegadoAbajo.current) elemento.scrollTop = elemento.scrollHeight
  }, [ultimoId, datos])
  const cargado = datos !== null
  // Las fotos llegan después y agrandan la lista: si se estaba abajo, se sigue abajo.
  useEffect(() => {
    const elemento = lista.current
    const contenido = elemento?.firstElementChild
    if (!elemento || !contenido) return
    const observador = new ResizeObserver(() => {
      if (pegadoAbajo.current) elemento.scrollTop = elemento.scrollHeight
    })
    observador.observe(contenido)
    return () => observador.disconnect()
  }, [cargado])

  async function cargarAnteriores() {
    const primero = mensajes[0]
    if (!primero) return
    try {
      const viejos = await api.buzon.abrir(credenciales, id, primero.creado_en)
      pegadoAbajo.current = false
      setAnteriores((actuales) => [...viejos.mensajes, ...actuales])
      setHayAnteriores(viejos.hay_mas)
    } catch (error) {
      toast.error(mensajeDeError(error))
    }
  }

  // Elegir, pegar o soltar archivos abre la vista previa (o suma a la que ya está abierta).
  function adjuntar(archivos: FileList | File[]) {
    const lista = [...archivos].filter((archivo) => archivo.size > 0)
    if (lista.length === 0) return
    const caben = lista.slice(0, MAX_ADJUNTOS - adjuntos.length)
    if (caben.length < lista.length) toast.error(`Van hasta ${MAX_ADJUNTOS} archivos por mensaje.`)
    setAdjuntos((actuales) => [...actuales, ...caben.map(nuevoAdjunto)])
  }

  // Ctrl+V con una captura o archivos copiados, aunque no se esté escribiendo (el campo y la vista previa ya lo atienden).
  const adjuntarVivo = useRef(adjuntar)
  useEffect(() => {
    adjuntarVivo.current = adjuntar
  })
  useEffect(() => {
    const alPegar = (event: ClipboardEvent) => {
      if (event.defaultPrevented || !event.clipboardData || event.clipboardData.files.length === 0) return
      const destino = event.target as HTMLElement | null
      if (destino?.closest("input, textarea, [contenteditable=true]")) return
      event.preventDefault()
      adjuntarVivo.current(event.clipboardData.files)
    }
    window.addEventListener("paste", alPegar)
    return () => window.removeEventListener("paste", alPegar)
  }, [])

  // Con adjuntos: primero se suben (las fotos, achicadas) y después va el mensaje con el comentario.
  async function enviarConAdjuntos(comentario: string) {
    if (avanceDeEnvio !== null) return
    const archivos = await Promise.all(adjuntos.map((adjunto) => comprimirImagen(adjunto.archivo)))
    const total = archivos.reduce((suma, archivo) => suma + archivo.size, 0) || 1
    let listo = 0
    setAvanceDeEnvio(0)
    const subidos: string[] = []
    try {
      for (const archivo of archivos) {
        const subido = await api.buzon.subir(credenciales, id, archivo, (avance) => setAvanceDeEnvio((listo + avance * archivo.size) / total))
        listo += archivo.size
        subidos.push(subido.id)
      }
      const mensaje = await api.buzon.enviar(credenciales, id, comentario, respondiendo?.id, subidos)
      soltarAdjuntos(adjuntos)
      setAdjuntos([])
      setTexto("")
      setRespondiendo(null)
      pegadoAbajo.current = true
      setDatos((actuales) => (actuales ? { ...actuales, mensajes: [...actuales.mensajes, mensaje] } : actuales))
      avisarEnEstaPestana({ tipo: "buzon", conversacion_id: id })
    } catch (error) {
      toast.error(mensajeDeError(error))
      // Lo que alcanzó a subir no queda suelto.
      for (const subido of subidos) void api.buzon.quitarArchivo(credenciales, subido).catch(() => {})
    } finally {
      setAvanceDeEnvio(null)
    }
  }

  async function enviar(event?: FormEvent) {
    event?.preventDefault()
    const limpio = texto.trim()
    if (!limpio || enviando) return
    setEnviando(true)
    try {
      const mensaje = await api.buzon.enviar(credenciales, id, limpio, respondiendo?.id)
      setTexto("")
      setRespondiendo(null)
      pegadoAbajo.current = true
      setDatos((actuales) => (actuales ? { ...actuales, mensajes: [...actuales.mensajes, mensaje] } : actuales))
      avisarEnEstaPestana({ tipo: "buzon", conversacion_id: id })
    } catch (error) {
      toast.error(mensajeDeError(error))
    } finally {
      setEnviando(false)
      campo.current?.focus()
    }
  }

  async function cambiar(cambios: CambiosConversacion, hecho?: string) {
    try {
      await api.buzon.actualizar(credenciales, id, cambios)
      if (hecho) toast.success(hecho)
      if (cambios.salir) {
        onVolver()
        onRecargar()
        return
      }
      avisarEnEstaPestana({ tipo: "buzon", conversacion_id: id })
    } catch (error) {
      toast.error(mensajeDeError(error))
    }
  }

  async function borrar(mensaje: MensajeBuzon) {
    try {
      await api.buzon.borrar(credenciales, mensaje.id)
      setDatos((actuales) => (actuales ? { ...actuales, mensajes: actuales.mensajes.filter((m) => m.id !== mensaje.id) } : actuales))
      setAnteriores((actuales) => actuales.filter((m) => m.id !== mensaje.id))
      avisarEnEstaPestana({ tipo: "buzon", conversacion_id: id })
    } catch (error) {
      toast.error(mensajeDeError(error))
    }
  }

  // Todas las fotos de la conversación, para pasar de una a otra en el visor.
  const imagenes = useMemo(
    () => mensajes.flatMap((mensaje) => (mensaje.archivos ?? []).filter(esImagenVisible).map((archivo) => ({ ...archivo, url: urlDeArchivoDelBuzon(archivo.id) }))),
    [mensajes]
  )
  const cargarImagen = useCallback((url: string) => api.urlDeImagen(credenciales, url), [credenciales])

  const nombre = nombreDeConversacion(conversacion, yo, perfilesPorId)
  const otro = otroDe(conversacion, yo)
  const presencia = otro ? enLinea.get(otro) : undefined
  const area = conversacion.area_id ? areas.find((a) => a.id === conversacion.area_id) : undefined
  const otrosMiembros = conversacion.miembros.filter((m) => m.perfil_id !== yo)
  const nombreDe = (perfilId: string) => perfilesPorId.get(perfilId)?.nombre ?? "Alguien"
  const subtitulo =
    conversacion.tipo === "directa"
      ? presencia?.en_linea
        ? "En línea"
        : presencia?.visto_en
          ? `Última conexión ${ultimaConexion(presencia.visto_en)}`
          : null
      : conversacion.tipo === "grupo"
        ? ["Tú", ...otrosMiembros.map((m) => nombreDe(m.perfil_id))].join(", ")
        : [
            conversacion.mia ? (conversacion.anonima ? "La dejaste tú, sin tu nombre" : "La dejaste tú") : conversacion.anonima ? "Anónima" : `De ${nombreDe(conversacion.creado_por ?? "")}`,
            area ? `para ${area.nombre}` : null,
          ]
            .filter(Boolean)
            .join(" · ")
  // «Visto» debajo del último mensaje mío: de a dos, si la otra persona lo leyó; en grupo, quiénes.
  const ultimoMio = [...mensajes].reverse().find((m) => m.tipo === "mensaje" && m.mio)
  const vieron = ultimoMio ? otrosMiembros.filter((m) => m.leido_en && m.leido_en >= ultimoMio.creado_en) : []
  const vistoTexto =
    ultimoMio && ultimoMio.id === mensajes.at(-1)?.id && vieron.length > 0
      ? conversacion.tipo === "directa"
        ? "Visto"
        : vieron.length === otrosMiembros.length
          ? "Visto por todos"
          : `Visto por ${vieron.map((m) => nombreDe(m.perfil_id)).join(", ")}`
      : null
  const puedeVolverPendiente = conversacion.tipo === "sugerencia" && !conversacion.mia && !conversacion.pendiente_id
  const fuera = personas.filter((p) => !conversacion.miembros.some((m) => m.perfil_id === p.id))

  const acciones = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label="Más opciones de la conversación">
          <MoreVertical />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        {conversacion.tipo === "sugerencia" && (
          <>
            {puedeVolverPendiente && (
              <DropdownMenuItem onSelect={() => setVolviendoPendiente(true)}>
                <ListPlus /> Volverla pendiente
              </DropdownMenuItem>
            )}
            {conversacion.estado === "cerrada" ? (
              <DropdownMenuItem onSelect={() => cambiar({ estado: "abierta" })}>
                <Reply /> Volver a abrirla
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem onSelect={() => cambiar({ estado: "cerrada" })}>
                <CheckCheck /> Cerrarla
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
          </>
        )}
        {conversacion.tipo === "grupo" && (
          <>
            <DropdownMenuItem onSelect={() => setRenombrando(conversacion.titulo ?? "")}>
              <Pencil /> Cambiar el nombre
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setAgregando(true)} disabled={fuera.length === 0}>
              <UserPlus /> Agregar personas
            </DropdownMenuItem>
            <DropdownMenuSeparator />
          </>
        )}
        <DropdownMenuItem onSelect={() => cambiar({ silenciada: !conversacion.silenciada }, conversacion.silenciada ? "Vuelve a sonar." : "Silenciada: no suena ni suma en el buzón.")}>
          {conversacion.silenciada ? <Bell /> : <BellOff />} {conversacion.silenciada ? "Activar el sonido" : "Silenciar"}
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={() => {
            void cambiar({ archivada: !conversacion.archivada }, conversacion.archivada ? undefined : "Archivada: vuelve a la lista con el próximo mensaje.")
            if (!conversacion.archivada) onVolver()
          }}
        >
          {conversacion.archivada ? <ArchiveRestore /> : <Archive />} {conversacion.archivada ? "Sacar del archivo" : "Archivar"}
        </DropdownMenuItem>
        {conversacion.tipo === "grupo" && (
          <DropdownMenuItem variant="destructive" onSelect={() => setSaliendo(true)}>
            <LogOut /> Salir del grupo
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )

  return (
    <>
      <Encabezado onVolver={onVolver} onCerrar={onCerrar} acciones={acciones}>
        <IconoConversacion conversacion={conversacion} yo={yo} perfilesPorId={perfilesPorId} enLinea={presencia?.en_linea} />
        <div className="flex min-w-0 flex-col">
          {renombrando !== null ? (
            <form
              className="flex items-center gap-1"
              onSubmit={(event) => {
                event.preventDefault()
                if (renombrando.trim()) void cambiar({ titulo: renombrando.trim() })
                setRenombrando(null)
              }}
            >
              <Input value={renombrando} onChange={(event) => setRenombrando(event.target.value)} maxLength={MAX_TITULO} autoFocus aria-label="Nombre del grupo" className="h-7" />
              <Button type="submit" size="icon-sm" aria-label="Guardar el nombre">
                <Check />
              </Button>
              <Button type="button" variant="ghost" size="icon-sm" onClick={() => setRenombrando(null)} aria-label="Cancelar">
                <X />
              </Button>
            </form>
          ) : (
            <h3 className="flex items-center gap-1.5 truncate font-heading font-semibold">
              {conversacion.tipo === "sugerencia" && <span className="text-muted-foreground">Sugerencia:</span>}
              <span className="truncate">{nombre}</span>
              {conversacion.silenciada && <BellOff className="size-3.5 shrink-0 text-muted-foreground" aria-label="Silenciada" />}
            </h3>
          )}
          {subtitulo && <p className={cn("truncate text-xs", presencia?.en_linea ? "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground")}>{subtitulo}</p>}
        </div>
        {conversacion.tipo === "sugerencia" && conversacion.estado && (
          <span className={cn("ml-auto shrink-0 rounded-full px-2 py-0.5 text-xs font-medium", ESTADOS[conversacion.estado].clase)}>
            {ESTADOS[conversacion.estado].texto}
          </span>
        )}
      </Encabezado>
      {conversacion.tipo === "sugerencia" && (conversacion.pendiente_id || conversacion.mia) && (
        <div className="flex items-center gap-2 border-b bg-muted/40 px-4 py-2 text-xs text-muted-foreground">
          {conversacion.pendiente_id ? (
            <>
              <ListPlus className="size-3.5" /> Se volvió el pendiente{" "}
              {referencias.porNumero.get(conversacion.pendiente_numero ?? -1) ? (
                <ReferenciaPendiente
                  pendiente={referencias.porNumero.get(conversacion.pendiente_numero!)!}
                  texto={`#${conversacion.pendiente_numero}`}
                  mio={false}
                  referencias={referencias}
                />
              ) : (
                <strong>#{conversacion.pendiente_numero}</strong>
              )}
            </>
          ) : (
            <>
              {conversacion.anonima ? <EyeOff className="size-3.5" /> : <Lightbulb className="size-3.5" />}
              {conversacion.anonima
                ? "Quienes la reciben no saben que es tuya: tus mensajes aquí salen como «Anónimo»."
                : "Quienes la reciben pueden contestarte aquí y volverla un pendiente."}
            </>
          )}
        </div>
      )}
      <div
        ref={lista}
        onScroll={(event) => {
          const elemento = event.currentTarget
          pegadoAbajo.current = elemento.scrollHeight - elemento.scrollTop - elemento.clientHeight < 80
        }}
        className="min-h-0 flex-1 overflow-y-auto px-4 py-3"
      >
        {!datos ? (
          <p className="py-10 text-center text-sm text-muted-foreground">Cargando…</p>
        ) : (
          <ol className="m-0 flex list-none flex-col gap-1 p-0">
            {hayAnteriores && (
              <li className="flex justify-center pb-2">
                <Button variant="outline" size="sm" onClick={cargarAnteriores}>
                  Ver mensajes anteriores
                </Button>
              </li>
            )}
            {mensajes.length === 0 && <li className="py-10 text-center text-sm text-muted-foreground">Todavía no hay mensajes. Escribe el primero.</li>}
            {mensajes.map((mensaje, indice) => {
              const anterior = mensajes[indice - 1]
              const otroDia = !anterior || nombreDelDia(anterior.creado_en) !== nombreDelDia(mensaje.creado_en)
              // Seguidos del mismo autor en pocos minutos van juntos (sin repetir nombre ni avatar).
              const seguido =
                !otroDia &&
                anterior?.tipo === "mensaje" &&
                mensaje.tipo === "mensaje" &&
                anterior.autor === mensaje.autor &&
                anterior.perfil_id === mensaje.perfil_id &&
                Date.parse(mensaje.creado_en) - Date.parse(anterior.creado_en) < 5 * 60_000
              return (
                <li key={mensaje.id} className="flex flex-col">
                  {otroDia && (
                    <div className="my-2 flex justify-center">
                      <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground first-letter:uppercase">{nombreDelDia(mensaje.creado_en)}</span>
                    </div>
                  )}
                  {mensaje.tipo === "aviso" ? (
                    <p className="my-1 text-center text-xs text-muted-foreground" title={fechaCompleta.format(new Date(mensaje.creado_en))}>
                      <strong className="font-medium">{mensaje.autor}</strong> {mensaje.texto}
                    </p>
                  ) : (
                    <Burbuja
                      mensaje={mensaje}
                      conNombre={conversacion.tipo !== "directa" && !seguido}
                      conAvatar={!mensaje.mio && conversacion.tipo !== "directa"}
                      seguido={seguido}
                      perfil={mensaje.perfil_id ? perfilesPorId.get(mensaje.perfil_id) : undefined}
                      referencias={referencias}
                      credenciales={credenciales}
                      onVerImagen={(archivoId) => setAgrandada(Math.max(0, imagenes.findIndex((imagen) => imagen.id === archivoId)))}
                      onResponder={() => {
                        setRespondiendo(mensaje)
                        campo.current?.focus()
                      }}
                      onBorrar={() => setBorrando(mensaje)}
                      onIrA={(otroId) => document.getElementById(`mensaje-${otroId}`)?.scrollIntoView({ behavior: "smooth", block: "center" })}
                    />
                  )}
                </li>
              )
            })}
            {vistoTexto && (
              <li className="flex justify-end pr-1 text-[11px] text-muted-foreground">
                <CheckCheck className="mr-1 size-3.5 text-primary" /> {vistoTexto}
              </li>
            )}
          </ol>
        )}
      </div>
      <form
        onSubmit={enviar}
        className={cn("flex flex-col gap-2 border-t px-3 py-2.5 transition-colors", encima && "bg-primary/10")}
        onDragOver={(event) => {
          if (!traeArchivos(event)) return
          event.preventDefault()
          setEncima(true)
        }}
        onDragLeave={() => setEncima(false)}
        onDrop={(event) => {
          if (!traeArchivos(event)) return
          event.preventDefault()
          setEncima(false)
          adjuntar(event.dataTransfer.files)
        }}
      >
        {respondiendo && (
          <div className="flex items-start gap-2 rounded-md border-l-3 border-primary bg-muted/60 px-2.5 py-1.5 text-xs">
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-primary">Respondiendo a {respondiendo.mio ? "ti" : respondiendo.autor}</p>
              <p className="truncate text-muted-foreground">
                {respondiendo.texto ? sinFormato(respondiendo.texto) : respondiendo.archivos.length > 0 ? (respondiendo.archivos.every(esImagenVisible) ? "📷 Foto" : `📎 ${respondiendo.archivos[0].nombre}`) : ""}
              </p>
            </div>
            <button type="button" onClick={() => setRespondiendo(null)} aria-label="No responder" className="rounded-sm p-0.5 hover:bg-foreground/10">
              <X className="size-3.5" />
            </button>
          </div>
        )}
        <div className="flex items-end gap-2">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => selector.current?.click()}
            aria-label="Adjuntar fotos o archivos"
            title="Adjuntar fotos o archivos (también puedes pegarlos con Ctrl+V o soltarlos aquí)"
            className="size-10 shrink-0 text-muted-foreground"
          >
            <Paperclip />
          </Button>
          <input
            ref={selector}
            type="file"
            multiple
            hidden
            onChange={(event) => {
              if (event.target.files) adjuntar(event.target.files)
              event.target.value = ""
            }}
          />
          <Textarea
            ref={campo}
            value={texto}
            onChange={(event) => setTexto(event.target.value)}
            onPaste={(event) => {
              // Una captura o archivos copiados: a la vista previa. El texto se pega como siempre.
              if (event.clipboardData.files.length === 0) return
              event.preventDefault()
              adjuntar(event.clipboardData.files)
            }}
            onKeyDown={(event: KeyboardEvent<HTMLTextAreaElement>) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault()
                void enviar()
              }
            }}
            maxLength={MAX_MENSAJE}
            rows={1}
            placeholder={conversacion.mia && conversacion.anonima ? "Escribe (sale como «Anónimo»)…" : "Escribe un mensaje…"}
            aria-label="Mensaje"
            autoFocus
            className="max-h-40 min-h-10 resize-none"
          />
          <Button type="submit" size="icon" disabled={!texto.trim() || enviando} aria-label="Enviar">
            <SendHorizontal />
          </Button>
        </div>
      </form>

      {adjuntos.length > 0 && (
        <VistaPreviaAdjuntos
          adjuntos={adjuntos}
          onCambiar={setAdjuntos}
          onCancelar={() => {
            soltarAdjuntos(adjuntos)
            setAdjuntos([])
            campo.current?.focus()
          }}
          onEnviar={(comentario) => void enviarConAdjuntos(comentario)}
          avance={avanceDeEnvio}
          textoInicial={texto}
          arriba={respondiendo ? `respondiendo a ${respondiendo.mio ? "ti" : respondiendo.autor}` : `para ${nombre}`}
        />
      )}
      <VisorImagenes
        imagenes={imagenes}
        cargar={cargarImagen}
        inicial={agrandada}
        etiqueta="Fotos de la conversación"
        onCerrar={() => setAgrandada(null)}
        onAbrirOriginal={(imagen) => {
          const archivo = imagenes.find((a) => a.id === imagen.id)
          if (archivo) void abrirDelBuzon(credenciales, archivo)
        }}
      />
      <AlertDialog open={borrando !== null} onOpenChange={(abierto) => !abierto && setBorrando(null)}>
        <AlertDialogContent size="sm">
          <AlertDialogHeader>
            <AlertDialogTitle>¿Borrar el mensaje?</AlertDialogTitle>
            <AlertDialogDescription>Se borra para todos en la conversación.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => borrando && borrar(borrando)}>
              Borrar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={saliendo} onOpenChange={setSaliendo}>
        <AlertDialogContent size="sm">
          <AlertDialogHeader>
            <AlertDialogTitle>¿Salir de «{nombre}»?</AlertDialogTitle>
            <AlertDialogDescription>Dejas de ver sus mensajes. Alguien del grupo te puede volver a agregar.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => cambiar({ salir: true }, "Saliste del grupo.")}>
              Salir
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AgregarPersonas
        abierto={agregando}
        onAbiertoChange={setAgregando}
        personas={fuera}
        onAgregar={(ids) => cambiar({ agregar: ids })}
      />
      {puedeVolverPendiente && (
        <VolverPendiente
          abierto={volviendoPendiente}
          onAbiertoChange={setVolviendoPendiente}
          credenciales={credenciales}
          conversacion={conversacion}
          personas={personas}
          yo={yo}
          perfilesPorId={perfilesPorId}
          onCreado={(pendienteId) => {
            avisarEnEstaPestana({ tipo: "buzon", conversacion_id: id })
            avisarEnEstaPestana({ tipo: "pendientes" })
            void cargar()
            referencias.onAbrir(pendienteId)
          }}
        />
      )}
    </>
  )
}

function Burbuja({
  mensaje,
  conNombre,
  conAvatar,
  seguido,
  perfil,
  referencias,
  onResponder,
  onBorrar,
  onIrA,
  credenciales,
  onVerImagen,
}: {
  mensaje: MensajeBuzon
  conNombre: boolean
  conAvatar: boolean
  seguido: boolean
  perfil: Perfil | undefined
  referencias: Referencias
  credenciales: string
  onVerImagen: (archivoId: string) => void
  onResponder: () => void
  onBorrar: () => void
  onIrA: (id: string) => void
}) {
  const { mio } = mensaje
  const accion =
    "rounded-sm p-1 text-muted-foreground opacity-0 outline-none group-hover:opacity-100 hover:bg-accent hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring [@media(hover:none)]:opacity-100"
  return (
    <div id={`mensaje-${mensaje.id}`} className={cn("group flex items-end gap-2", mio ? "flex-row-reverse" : "flex-row", !seguido && "mt-1.5")}>
      {conAvatar &&
        (seguido ? (
          <span className="w-8 shrink-0" />
        ) : mensaje.anonimo ? (
          <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground" title="Anónimo">
            <EyeOff className="size-4" />
          </span>
        ) : (
          <PerfilAvatar perfil={perfil} size="default" className="shrink-0" />
        ))}
      <div className={cn("flex max-w-[min(34rem,80%)] min-w-0 flex-col", mio ? "items-end" : "items-start")}>
        {conNombre && !mio && (
          <span className="px-1 pb-0.5 text-xs font-semibold" style={perfil ? { color: perfil.color } : undefined}>
            {mensaje.autor}
          </span>
        )}
        <div
          className={cn(
            "flex max-w-full min-w-0 flex-col gap-1 rounded-2xl px-3 py-2 text-sm",
            // Con fotos o archivos, el texto va al ancho de lo adjunto (como en WhatsApp).
            mensaje.archivos?.length > 0 && "max-w-74 p-1.5",
            mio ? "rounded-br-md bg-primary text-primary-foreground" : "rounded-bl-md bg-muted"
          )}
          title={fechaCompleta.format(new Date(mensaje.creado_en))}
        >
          {mensaje.respuesta && (
            <button
              type="button"
              onClick={() => mensaje.respuesta && !mensaje.respuesta.borrado && onIrA(mensaje.respuesta.id)}
              className={cn(
                "rounded-md border-l-3 px-2 py-1 text-left text-xs",
                mio ? "border-primary-foreground/60 bg-primary-foreground/15" : "border-primary bg-background/60"
              )}
            >
              {mensaje.respuesta.borrado ? (
                <span className="italic opacity-80">Mensaje borrado</span>
              ) : (
                <>
                  <span className="block font-semibold">{mensaje.respuesta.autor}</span>
                  <span className="line-clamp-2 opacity-80">{sinFormato(mensaje.respuesta.extracto)}</span>
                </>
              )}
            </button>
          )}
          {mensaje.archivos?.length > 0 && <AdjuntosDeMensaje credenciales={credenciales} archivos={mensaje.archivos} mio={mio} onVerImagen={onVerImagen} />}
          {mensaje.texto && (
            <TextoConFormato texto={mensaje.texto} mio={mio} hoja={(texto) => formatear(texto, mio, referencias)} className={cn(mensaje.archivos?.length > 0 && "px-1.5")} />
          )}
          <span className={cn("self-end text-[10px] leading-none", mensaje.archivos?.length > 0 && "px-1.5", mio ? "text-primary-foreground/70" : "text-muted-foreground")}>
            {hora.format(new Date(mensaje.creado_en))}
          </span>
        </div>
      </div>
      <div className="flex shrink-0 items-center self-center">
        <button type="button" onClick={onResponder} className={accion} aria-label="Responder">
          <Reply className="size-3.5" />
        </button>
        {mio && (
          <button type="button" onClick={onBorrar} className={accion} aria-label="Borrar el mensaje">
            <Trash2 className="size-3.5" />
          </button>
        )}
      </div>
    </div>
  )
}

function AgregarPersonas({
  abierto,
  onAbiertoChange,
  personas,
  onAgregar,
}: {
  abierto: boolean
  onAbiertoChange: (abierto: boolean) => void
  personas: Perfil[]
  onAgregar: (ids: string[]) => void
}) {
  const [elegidas, setElegidas] = useState<string[]>([])
  return (
    <Dialog
      open={abierto}
      onOpenChange={(siguiente) => {
        onAbiertoChange(siguiente)
        if (!siguiente) setElegidas([])
      }}
    >
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Agregar al grupo</DialogTitle>
          <DialogDescription>Verán los mensajes desde que entran.</DialogDescription>
        </DialogHeader>
        <Elegidas ids={elegidas} personas={personas} onQuitar={(id) => setElegidas(elegidas.filter((otro) => otro !== id))} />
        <ElegirPersonas personas={personas} elegidas={elegidas} onCambiar={setElegidas} vacio="Ya están todos." />
        <DialogFooter>
          <Button
            disabled={elegidas.length === 0}
            onClick={() => {
              onAgregar(elegidas)
              setElegidas([])
              onAbiertoChange(false)
            }}
          >
            <UserPlus /> Agregar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function VolverPendiente({
  abierto,
  onAbiertoChange,
  credenciales,
  conversacion,
  personas,
  yo,
  perfilesPorId,
  onCreado,
}: {
  abierto: boolean
  onAbiertoChange: (abierto: boolean) => void
  credenciales: string
  conversacion: Conversacion
  personas: Perfil[]
  yo: string
  perfilesPorId: Map<string, Perfil>
  onCreado: (pendienteId: string) => void
}) {
  const [titulo, setTitulo] = useState(conversacion.titulo ?? "")
  const [responsable, setResponsable] = useState(yo)
  const [creando, setCreando] = useState(false)
  const opciones = [perfilesPorId.get(yo), ...personas].filter((perfil): perfil is Perfil => Boolean(perfil))

  async function crear(event: FormEvent) {
    event.preventDefault()
    if (!titulo.trim() || creando) return
    setCreando(true)
    try {
      const { pendiente } = await api.buzon.aPendiente(credenciales, conversacion.id, {
        texto: titulo.trim(),
        perfil_id: responsable === NADIE ? null : responsable,
      })
      toast.success(`Se creó el pendiente #${pendiente.numero}.`)
      onAbiertoChange(false)
      onCreado(pendiente.id)
    } catch (error) {
      toast.error(mensajeDeError(error))
    } finally {
      setCreando(false)
    }
  }

  return (
    <Dialog open={abierto} onOpenChange={onAbiertoChange}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={crear} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>Volver pendiente la sugerencia</DialogTitle>
            <DialogDescription>
              Se crea en el área de la sugerencia, con lo que se habló en su descripción
              {conversacion.anonima ? " (sin el nombre de quien la dejó)" : ""}. La sugerencia queda cerrada.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            <Label htmlFor="sugerencia-pendiente">Título del pendiente</Label>
            <Input id="sugerencia-pendiente" value={titulo} onChange={(event) => setTitulo(event.target.value)} maxLength={500} autoFocus />
          </div>
          <div className="flex flex-col gap-2">
            <Label>Responsable</Label>
            <Select value={responsable} onValueChange={setResponsable}>
              <SelectTrigger aria-label="Responsable del pendiente" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {opciones.map((perfil) => (
                  <SelectItem key={perfil.id} value={perfil.id}>
                    <PerfilAvatar perfil={perfil} size="sm" /> {perfil.id === yo ? `${perfil.nombre} (tú)` : perfil.nombre}
                  </SelectItem>
                ))}
                <SelectItem value={NADIE}>
                  <PerfilAvatar perfil={null} size="sm" /> Sin asignar
                </SelectItem>
              </SelectContent>
            </Select>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onAbiertoChange(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={!titulo.trim() || creando}>
              <ListPlus /> Crear el pendiente
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
