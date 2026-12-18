import { useState, type ReactNode } from "react"
import { ChevronDown, CornerDownRight, EyeOff, Flag, ListTree, Plus, Sparkles, X } from "lucide-react"
import { toast } from "sonner"

import { PerfilAvatar } from "@/components/perfil-avatar"
import { Button } from "@/components/ui/button"
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command"
import { Input } from "@/components/ui/input"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { api, esNoAutorizado, mensajeDeError, type Pendiente, type Perfil } from "@/lib/api"
import { unirNombres } from "@/lib/actividad"
import { COLUMNAS, NADIE } from "@/lib/estados"
import { cn } from "@/lib/utils"

const DIA_MS = 24 * 60 * 60_000
// Desde cuántos días sin cambios una parte abierta se nombra como quieta.
const DIAS_QUIETA = 3
// Lo que se ve de «Qué hacer hoy».
const MAX_PARA_HOY = 6
// Se recuerda en este navegador si se ocultó el resumen.
const CLAVE_OCULTAR = "pendientes:partes-sin-resumen"

const ORDEN_ESTADO = { haciendo: 0, pendiente: 1, hecho: 2 } as const

export type Avance = { total: number; hechas: number }

// Lo que llama la atención de una parte, de lo más grave a lo menos.
type Senal = { texto: string; grave?: boolean }

function senalesDe(parte: Pendiente, perfilesPorId: Map<string, Perfil>, ahora: number): Senal[] {
  const senales: Senal[] = []
  const abierta = parte.estado !== "hecho"
  if (abierta && parte.urgente_en) senales.push({ texto: "Urgente", grave: true })
  if (abierta && parte.rebotado_en)
    senales.push({
      texto: parte.rebote_nota ? `Rebotado: ${parte.rebote_nota}` : "Rebotado",
      grave: true,
    })
  if (parte.incumplido_en) senales.push({ texto: "Checklist incumplido", grave: true })
  if (parte.num_observaciones > 0) {
    senales.push({
      texto: parte.num_observaciones === 1 ? "1 observación sin atender" : `${parte.num_observaciones} observaciones sin atender`,
    })
  }
  if (parte.estado === "hecho" && parte.revisiones.length > 0) {
    const quienes = parte.revisiones.map((r) => perfilesPorId.get(r.revisor_id)?.nombre ?? "alguien")
    senales.push({ texto: `Espera la revisión de ${unirNombres(quienes)}` })
  }
  if (abierta && !parte.perfil_id) senales.push({ texto: "Sin responsable" })
  const dias = Math.floor((ahora - Date.parse(parte.actualizado_en)) / DIA_MS)
  if (abierta && dias >= DIAS_QUIETA) senales.push({ texto: `Sin cambios hace ${dias} días` })
  return senales
}

// Qué conviene hacer hoy con una parte y qué tan pronto (menor, antes). Null: nada.
function paraHoy(parte: Pendiente, perfilesPorId: Map<string, Perfil>): { orden: number; que: string } | null {
  if (parte.estado === "hecho") {
    if (parte.revisiones.length === 0) return null
    const quienes = parte.revisiones.map((r) => perfilesPorId.get(r.revisor_id)?.nombre ?? "alguien")
    return { orden: 2, que: `Revisarla: ${unirNombres(quienes)}` }
  }
  if (parte.urgente_en) return { orden: 0, que: "Es urgente" }
  if (parte.rebotado_en) return { orden: 1, que: "Corregir lo que pidió la revisión" }
  if (!parte.perfil_id) return { orden: 5, que: "Darle un responsable" }
  if (parte.estado === "haciendo") return { orden: 3, que: "Terminarla: ya está en Haciendo" }
  return { orden: 4, que: "Empezarla" }
}

function Estado({ parte }: { parte: Pendiente }) {
  const columna = COLUMNAS.find((c) => c.id === parte.estado)
  return (
    <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
      <span className="size-2 rounded-full" style={{ backgroundColor: columna?.color }} />
      {columna?.name}
    </span>
  )
}

function Enlace({ parte, onAbrir }: { parte: Pendiente; onAbrir: (id: string) => void }) {
  return (
    <button
      type="button"
      className="min-w-0 truncate text-left font-medium text-primary underline-offset-2 hover:underline"
      onClick={() => onAbrir(parte.id)}
      title={`Abrir #${parte.numero}`}
    >
      #{parte.numero} · {parte.texto}
    </button>
  )
}

type Pregunta = "traba" | "quien" | "hoy"
const PREGUNTAS: { id: Pregunta; boton: string; titulo: string }[] = [
  { id: "traba", boton: "Qué lo traba", titulo: "¿Qué lo está trabando?" },
  {
    id: "quien",
    boton: "Quién tiene qué",
    titulo: "¿Quién tiene partes abiertas?",
  },
  { id: "hoy", boton: "Qué hacer hoy", titulo: "¿Qué conviene hacer hoy?" },
]

// El resumen de un pendiente padre: qué lo traba, quién tiene qué y qué hacer hoy. Lo calcula el tablero con los datos de
// sus partes; cada respuesta enlaza a la parte de donde sale.
function Resumen({
  padre,
  partes,
  perfilesPorId,
  ahora,
  onAbrir,
  onCerrarPadre,
  onOcultar,
}: {
  padre: Pendiente
  partes: Pendiente[]
  perfilesPorId: Map<string, Perfil>
  ahora: number
  onAbrir: (id: string) => void
  onCerrarPadre: () => void
  onOcultar: () => void
}) {
  const [pregunta, setPregunta] = useState<Pregunta>("traba")
  const abiertas = partes.filter((p) => p.estado !== "hecho")
  const titulo = PREGUNTAS.find((p) => p.id === pregunta)?.titulo

  let respuesta: ReactNode
  if (partes.length > 0 && abiertas.length === 0 && padre.estado !== "hecho" && pregunta !== "quien") {
    respuesta = (
      <div className="flex flex-col items-start gap-2">
        <p className="m-0">Todas las partes están hechas: ya se puede cerrar #{padre.numero}.</p>
        <Button size="sm" onClick={onCerrarPadre}>
          <Flag /> Pasarlo a Hecho
        </Button>
      </div>
    )
  } else if (pregunta === "traba") {
    const conSenales = partes
      .map((parte) => ({
        parte,
        senales: senalesDe(parte, perfilesPorId, ahora),
      }))
      .filter(({ senales }) => senales.length > 0)
      .sort((a, b) => Number(Boolean(b.senales[0].grave)) - Number(Boolean(a.senales[0].grave)))
    respuesta =
      conSenales.length === 0 ? (
        <p className="m-0">
          Nada trabado. {abiertas.length === 1 ? "Queda 1 parte abierta" : `Quedan ${abiertas.length} partes abiertas`}, todas con responsable y
          movimiento reciente.
        </p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {conSenales.map(({ parte, senales }) => (
            <li key={parte.id} className="flex min-w-0 flex-col">
              <Enlace parte={parte} onAbrir={onAbrir} />
              <span className="text-xs text-muted-foreground">
                {/* Sin responsable ya es una de sus señales. */}
                {parte.perfil_id && `${perfilesPorId.get(parte.perfil_id)?.nombre ?? "Alguien"} · `}
                {senales.map((senal, i) => (
                  <span key={senal.texto} className={cn(senal.grave && "font-medium text-destructive")}>
                    {i > 0 && " · "}
                    {senal.texto}
                  </span>
                ))}
              </span>
            </li>
          ))}
        </ul>
      )
  } else if (pregunta === "quien") {
    const porPersona = new Map<string, Pendiente[]>()
    for (const parte of abiertas) porPersona.set(parte.perfil_id ?? NADIE, [...(porPersona.get(parte.perfil_id ?? NADIE) ?? []), parte])
    respuesta =
      abiertas.length === 0 ? (
        <p className="m-0">Nadie: no queda ninguna parte abierta.</p>
      ) : (
        <div className="flex flex-col gap-3">
          {[...porPersona].map(([perfilId, suyas]) => {
            const perfil = perfilesPorId.get(perfilId)
            return (
              <div key={perfilId} className="flex flex-col gap-1">
                <span className="flex items-center gap-1.5 text-xs font-semibold">
                  <PerfilAvatar perfil={perfil ?? null} size="xs" /> {perfil?.nombre ?? "Sin responsable"}
                  <span className="font-normal text-muted-foreground">· {suyas.length}</span>
                </span>
                {suyas.map((parte) => (
                  <span key={parte.id} className="flex min-w-0 items-center gap-2 pl-6">
                    <Enlace parte={parte} onAbrir={onAbrir} />
                    <Estado parte={parte} />
                  </span>
                ))}
              </div>
            )
          })}
        </div>
      )
  } else {
    const lista = partes
      .map((parte) => ({ parte, hoy: paraHoy(parte, perfilesPorId) }))
      .filter((item): item is { parte: Pendiente; hoy: { orden: number; que: string } } => item.hoy !== null)
      .sort((a, b) => a.hoy.orden - b.hoy.orden || Date.parse(a.parte.actualizado_en) - Date.parse(b.parte.actualizado_en))
    respuesta =
      lista.length === 0 ? (
        <p className="m-0">Nada pendiente para hoy.</p>
      ) : (
        <ol className="m-0 flex list-decimal flex-col gap-2 pl-5 marker:text-muted-foreground">
          {lista.slice(0, MAX_PARA_HOY).map(({ parte, hoy }) => (
            <li key={parte.id}>
              <div className="flex min-w-0 flex-col">
                <Enlace parte={parte} onAbrir={onAbrir} />
                <span className="text-xs text-muted-foreground">
                  {perfilesPorId.get(parte.perfil_id ?? "")?.nombre ?? "Sin responsable"} · {hoy.que}
                </span>
              </div>
            </li>
          ))}
        </ol>
      )
  }

  return (
    <div className="flex flex-col gap-3 rounded-lg border-t-2 border-t-primary bg-muted/40 p-3">
      <div className="flex items-center gap-2">
        <Sparkles className="size-4 text-primary" />
        <span className="text-sm font-semibold">Cómo va</span>
        <Button variant="ghost" size="xs" className="ml-auto text-muted-foreground" onClick={onOcultar} title="Ocultar este resumen">
          <EyeOff /> Ocultar
        </Button>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {PREGUNTAS.map((p) => (
          <Button key={p.id} size="xs" variant={pregunta === p.id ? "secondary" : "outline"} onClick={() => setPregunta(p.id)}>
            {p.boton}
          </Button>
        ))}
      </div>
      <p className="m-0 ml-auto max-w-[85%] rounded-xl rounded-br-sm bg-primary/10 px-3 py-1.5 text-sm text-primary">{titulo}</p>
      <div className="text-sm">{respuesta}</div>
    </div>
  )
}

// Las partes de un pendiente padre: su avance, la lista (cada una es un pendiente con su responsable, que se abre encima)
// y el resumen. Aquí mismo se le agregan partes nuevas, con el proyecto y el área del padre.
export function PartesPendiente({
  credenciales,
  padre,
  partes,
  ocultas,
  perfiles,
  perfilesPorId,
  agregando,
  onAgregando,
  onAbrir,
  onCreada,
  onCerrarPadre,
  onSalir,
}: {
  credenciales: string
  padre: Pendiente
  // Las partes que se ven, y cuántas más tiene que no (de un proyecto privado de otro).
  partes: Pendiente[]
  ocultas: number
  perfiles: Perfil[]
  perfilesPorId: Map<string, Perfil>
  // Escribiendo la primera parte de un pendiente que no tenía.
  agregando: boolean
  onAgregando: (agregando: boolean) => void
  onAbrir: (id: string) => void
  onCreada: (nueva: Pendiente & { eligiendoTipo?: boolean }) => void
  onCerrarPadre: () => void
  onSalir: () => void
}) {
  const [nueva, setNueva] = useState("")
  const [responsable, setResponsable] = useState<string>(NADIE)
  const [guardando, setGuardando] = useState(false)
  const [sinResumen, setSinResumen] = useState(() => localStorage.getItem(CLAVE_OCULTAR) === "1")
  // La hora con la que se cuentan los días sin cambios: la de cuando se abrió.
  const [ahora] = useState(() => Date.now())

  if (partes.length === 0 && ocultas === 0 && !agregando) return null

  const total = partes.length + ocultas
  const hechas = partes.filter((p) => p.estado === "hecho").length
  const ordenadas = [...partes].sort((a, b) => ORDEN_ESTADO[a.estado] - ORDEN_ESTADO[b.estado])

  function ocultarResumen(ocultar: boolean) {
    setSinResumen(ocultar)
    localStorage.setItem(CLAVE_OCULTAR, ocultar ? "1" : "0")
  }

  async function agregar() {
    const texto = nueva.trim()
    if (!texto || guardando) return
    setGuardando(true)
    try {
      const creada = await api.crear(credenciales, {
        texto,
        proyecto_id: padre.proyecto_id,
        area_id: padre.area_id,
        perfil_id: responsable === NADIE ? null : responsable,
        padre_id: padre.id,
      })
      onCreada(creada)
      setNueva("")
    } catch (err) {
      if (esNoAutorizado(err)) onSalir()
      else toast.error(mensajeDeError(err))
    } finally {
      setGuardando(false)
    }
  }

  return (
    <section aria-label="Partes" className="flex flex-col gap-3 rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h3 className="m-0 flex items-center gap-1.5 text-sm font-semibold">
          <ListTree className="size-4 text-muted-foreground" /> Partes
        </h3>
        {total > 0 && (
          <span className={cn("text-xs tabular-nums", hechas === total ? "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground")}>
            {hechas} de {total} hechas
          </span>
        )}
        {sinResumen && total > 0 && (
          <Button variant="ghost" size="xs" className="ml-auto text-muted-foreground" onClick={() => ocultarResumen(false)}>
            <Sparkles /> Ver cómo va
          </Button>
        )}
      </div>
      {total > 0 && (
        <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
          <div
            className={cn("h-full rounded-full transition-all", hechas === total ? "bg-emerald-500" : "bg-primary")}
            style={{ width: `${(hechas / total) * 100}%` }}
          />
        </div>
      )}
      {total > 0 && !sinResumen && (
        <Resumen
          padre={padre}
          partes={partes}
          perfilesPorId={perfilesPorId}
          ahora={ahora}
          onAbrir={onAbrir}
          onCerrarPadre={onCerrarPadre}
          onOcultar={() => ocultarResumen(true)}
        />
      )}
      <ul className="m-0 flex list-none flex-col p-0">
        {ordenadas.map((parte) => {
          const perfil = parte.perfil_id ? perfilesPorId.get(parte.perfil_id) : undefined
          const graves = senalesDe(parte, perfilesPorId, ahora).filter((senal) => senal.grave)
          return (
            <li key={parte.id} className="-mx-2 flex min-w-0 items-center gap-3 rounded-md px-2 py-1.5 hover:bg-muted/60">
              <PerfilAvatar perfil={perfil ?? null} size="sm" />
              <button
                type="button"
                className="flex min-w-0 flex-1 flex-col text-left"
                onClick={() => onAbrir(parte.id)}
                title={`Abrir #${parte.numero}`}
              >
                <span className={cn("truncate text-sm", parte.estado === "hecho" && "text-muted-foreground line-through")}>
                  <span className="text-muted-foreground tabular-nums">#{parte.numero}</span> {parte.texto}
                </span>
                <span className="truncate text-xs text-muted-foreground">
                  {perfil?.nombre ?? "Sin responsable"}
                  {graves.length > 0 && <span className="font-medium text-destructive"> · {graves.map((g) => g.texto).join(" · ")}</span>}
                </span>
              </button>
              <Estado parte={parte} />
            </li>
          )
        })}
        {ocultas > 0 && (
          <li className="py-1.5 text-xs text-muted-foreground">
            {ocultas === 1 ? "1 parte más que no puedes ver" : `${ocultas} partes más que no puedes ver`} (de un proyecto privado).
          </li>
        )}
      </ul>
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          agregar()
        }}
      >
        <Input
          value={nueva}
          onChange={(event) => setNueva(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape" && total === 0) {
              event.stopPropagation()
              onAgregando(false)
            }
          }}
          autoFocus={agregando && total === 0}
          maxLength={500}
          placeholder="Agregar una parte…"
          aria-label="Nueva parte"
          className="h-8 min-w-40 flex-1"
        />
        <Select value={responsable} onValueChange={setResponsable}>
          <SelectTrigger aria-label="Responsable de la parte" size="sm" className="w-40">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {perfiles.map((perfil) => (
              <SelectItem key={perfil.id} value={perfil.id}>
                <PerfilAvatar perfil={perfil} size="sm" /> {perfil.nombre}
              </SelectItem>
            ))}
            <SelectItem value={NADIE}>
              <PerfilAvatar perfil={null} size="sm" /> Sin asignar
            </SelectItem>
          </SelectContent>
        </Select>
        <Button type="submit" size="sm" variant="secondary" disabled={!nueva.trim() || guardando}>
          <Plus /> Agregar
        </Button>
      </form>
    </section>
  )
}

// «Parte de»: el padre de un pendiente (se abre encima) o, si no tiene, elegir uno. Solo pueden ser padres los que no son
// parte de otro; un pendiente con partes no puede ser parte de nada.
export function ParteDe({
  pendiente,
  candidatos,
  onCambiar,
  onAbrir,
}: {
  pendiente: Pendiente
  candidatos: Pendiente[]
  onCambiar: (padreId: string | null) => void
  onAbrir: (id: string) => void
}) {
  const [abierto, setAbierto] = useState(false)
  const padre = pendiente.padre_id ? candidatos.find((p) => p.id === pendiente.padre_id) : undefined

  if (pendiente.padre_id) {
    return (
      <span className="flex min-w-0 items-center gap-1">
        <CornerDownRight className="size-4 shrink-0 text-muted-foreground" />
        {padre ? (
          <button
            type="button"
            className="min-w-0 truncate text-left text-primary underline-offset-2 hover:underline"
            onClick={() => onAbrir(padre.id)}
          >
            #{padre.numero} · {padre.texto}
          </button>
        ) : (
          <span className="text-muted-foreground">#{pendiente.padre_numero}</span>
        )}
        <Button
          variant="ghost"
          size="icon-xs"
          className="text-muted-foreground"
          aria-label="Ya no es parte de ese pendiente"
          onClick={() => onCambiar(null)}
        >
          <X />
        </Button>
      </span>
    )
  }

  const opciones = candidatos.filter((p) => p.id !== pendiente.id && !p.padre_id && p.estado !== "hecho" && !p.fecha)
  return (
    <Popover open={abierto} onOpenChange={setAbierto}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="sm" className="-ml-2 text-muted-foreground" role="combobox" aria-expanded={abierto}>
          <CornerDownRight /> Hacerlo parte de otro pendiente <ChevronDown />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 p-0">
        <Command>
          <CommandInput placeholder="Busca por número o título…" />
          <CommandList>
            <CommandEmpty>No hay un pendiente así.</CommandEmpty>
            <CommandGroup>
              {opciones.map((opcion) => (
                <CommandItem
                  key={opcion.id}
                  value={`#${opcion.numero} ${opcion.texto}`}
                  onSelect={() => {
                    onCambiar(opcion.id)
                    setAbierto(false)
                  }}
                >
                  <span className="text-muted-foreground tabular-nums">#{opcion.numero}</span>
                  <span className="min-w-0 truncate">{opcion.texto}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}

// En la tarjeta de un padre: cuántas de sus partes están hechas, con una barrita.
export function AvanceDeTarjeta({ avance }: { avance: Avance }) {
  const completo = avance.hechas === avance.total
  return (
    <span
      className={cn(
        "flex shrink-0 items-center gap-1 text-xs tabular-nums [&_svg]:size-3.5",
        completo ? "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground"
      )}
      title={`${avance.hechas} de ${avance.total} partes hechas`}
    >
      <ListTree />
      <span className="h-1 w-8 overflow-hidden rounded-full bg-muted" aria-hidden>
        <span
          className={cn("block h-full rounded-full", completo ? "bg-emerald-500" : "bg-primary")}
          style={{ width: `${(avance.hechas / avance.total) * 100}%` }}
        />
      </span>
      {avance.hechas}/{avance.total}
    </span>
  )
}
