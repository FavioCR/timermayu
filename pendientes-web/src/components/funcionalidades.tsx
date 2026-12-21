import { useState, type ReactNode } from "react"
import { DndContext, DragOverlay, MouseSensor, TouchSensor, useDraggable, useSensor, useSensors } from "@dnd-kit/core"
import { ArrowLeft, CalendarClock, ChevronRight, ExternalLink, GripVertical, Hourglass, ListTree, MessageSquare, Sparkles } from "lucide-react"

import { AsistentePartes } from "@/components/asistente-partes"
import { ZonaHacerParte } from "@/components/hacer-parte"
import { FilaOrdenable, ListaOrdenable } from "@/components/lista-ordenable"
import { PasoAPaso } from "@/components/paso-a-paso"
import { PerfilAvatar } from "@/components/perfil-avatar"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { diaConAno, diaCorto } from "@/lib/actividad"
import type { Pendiente, Perfil } from "@/lib/api"
import { organizacionDe, type Catalogo } from "@/lib/catalogo"
import { COLUMNAS } from "@/lib/estados"
import { padreDeZona, puedeSerParte, soloZonas } from "@/lib/hacer-parte"
import { avanceDe, estaVencido, hoyEnElEquipo, loQueEspera, nombrarEsperas, ordenarPartes, vanPasoAPaso, type Avance } from "@/lib/partes"
import { cn } from "@/lib/utils"

// Se recuerda en este navegador qué pestaña se dejó abierta: el asistente o la discusión.
const CLAVE_PESTANA = "pendientes:funcionalidades-pestana"
type Pestana = "asistente" | "discusion"

// Cuántos sueltos de cada proyecto se ven sin desplegar.
const SUELTOS_A_LA_VISTA = 5

type Filtro = "todos" | "resolver" | "espera" | "completado"
const FILTROS: { id: Filtro; nombre: string; vacio: string }[] = [
  { id: "todos", nombre: "Todos", vacio: "Todavía no tiene partes que puedas ver." },
  { id: "resolver", nombre: "Por resolver", vacio: "Nada por resolver: lo que queda espera a otro." },
  { id: "espera", nombre: "En espera", vacio: "Nada está esperando a otro." },
  { id: "completado", nombre: "Completado", vacio: "Todavía no se completa ninguna." },
]
const filtroDe = (parte: Pendiente): Filtro => (parte.estado === "hecho" ? "completado" : loQueEspera(parte).length > 0 ? "espera" : "resolver")

function Barra({ avance }: { avance: Avance }) {
  const completo = avance.total > 0 && avance.hechas === avance.total
  return (
    <div
      className="h-2 overflow-hidden rounded-full bg-muted"
      role="progressbar"
      aria-label="Avance"
      aria-valuemin={0}
      aria-valuemax={avance.total}
      aria-valuenow={avance.hechas}
    >
      <div
        className={cn("h-full rounded-full transition-all", completo ? "bg-emerald-500" : "bg-primary")}
        style={{ width: `${avance.total === 0 ? 0 : (avance.hechas / avance.total) * 100}%` }}
      />
    </div>
  )
}

function Pildora({ parte }: { parte: Pendiente }) {
  const filtro = filtroDe(parte)
  const columna = COLUMNAS.find((c) => c.id === parte.estado)
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs leading-none font-medium",
        filtro === "completado" && "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400",
        filtro === "espera" && "bg-amber-500/15 text-amber-700 dark:text-amber-400",
        filtro === "resolver" && "bg-muted text-foreground"
      )}
    >
      {filtro === "resolver" && <span className="size-2 rounded-full" style={{ backgroundColor: columna?.color }} />}
      {filtro === "completado" ? "Completado" : filtro === "espera" ? "En espera" : columna?.name}
    </span>
  )
}

type DatosDeFila = {
  pendiente: Pendiente
  perfilesPorId: Map<string, Perfil>
  hoy: string
  onAbrir: (id: string) => void
}

// Un pendiente en una lista: de quién es, para cuándo, a cuáles espera y cómo va.
function BotonDeFila({ pendiente, perfilesPorId, hoy, onAbrir }: DatosDeFila) {
  const perfil = pendiente.perfil_id ? perfilesPorId.get(pendiente.perfil_id) : undefined
  const esperas = loQueEspera(pendiente)
  return (
    <button
      type="button"
      onClick={() => onAbrir(pendiente.id)}
      className="-mx-2 flex min-w-0 flex-1 items-center gap-3 rounded-md px-2 py-3 text-left outline-none [cursor:inherit] hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring"
    >
      <PerfilAvatar perfil={perfil ?? null} size="sm" />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className={cn("text-sm font-medium break-words", pendiente.estado === "hecho" && "text-muted-foreground")}>{pendiente.texto}</span>
        <span className="text-xs text-muted-foreground">
          #{pendiente.numero} · {perfil?.nombre ?? "Sin responsable"}
          {pendiente.fecha_limite && ` · ${diaCorto(pendiente.fecha_limite)}`}
          {estaVencido(pendiente, hoy) && <span className="font-medium text-destructive"> · Vencido</span>}
          {esperas.length > 0 && ` · espera a ${nombrarEsperas(esperas)}`}
        </span>
      </span>
      {pendiente.num_comentarios > 0 && (
        <span
          className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground tabular-nums"
          title={pendiente.num_comentarios === 1 ? "1 mensaje en su chat" : `${pendiente.num_comentarios} mensajes en su chat`}
        >
          <MessageSquare className="size-3.5" /> {pendiente.num_comentarios}
        </span>
      )}
      <Pildora parte={pendiente} />
    </button>
  )
}

// Un suelto, que se puede llevar a una funcionalidad.
function FilaSuelta({ arrastrable, ...datos }: DatosDeFila & { arrastrable: boolean }) {
  const { listeners, setNodeRef, isDragging } = useDraggable({ id: datos.pendiente.id, disabled: !arrastrable })
  return (
    <li
      ref={setNodeRef}
      className={cn("flex items-center gap-1", arrastrable && "cursor-grab", isDragging && "opacity-40")}
      title={arrastrable ? "Arrástralo a una funcionalidad para hacerlo parte de ella" : undefined}
      {...listeners}
    >
      {arrastrable && <GripVertical className="-ml-2 size-4 shrink-0 text-muted-foreground" aria-hidden />}
      <BotonDeFila {...datos} />
    </li>
  )
}

// Los pendientes de un proyecto que no son parte de ninguna funcionalidad.
function Sueltos({
  pendientes,
  perfilesPorId,
  hoy,
  arrastrables,
  onAbrir,
}: {
  // Si hay alguna funcionalidad a donde llevarlos.
  arrastrables: boolean
  pendientes: Pendiente[]
  perfilesPorId: Map<string, Perfil>
  hoy: string
  onAbrir: (id: string) => void
}) {
  const [todos, setTodos] = useState(false)
  const enLista = ordenarPartes(pendientes)
  return (
    <div className="flex flex-col rounded-xl border bg-card px-4 py-2">
      <h3 className="m-0 py-1.5 text-xs font-semibold text-muted-foreground">
        Pendientes sueltos <span className="font-normal tabular-nums">· {pendientes.length}</span>
      </h3>
      <ul className="m-0 flex list-none flex-col divide-y p-0">
        {(todos ? enLista : enLista.slice(0, SUELTOS_A_LA_VISTA)).map((pendiente) => (
          <FilaSuelta key={pendiente.id} pendiente={pendiente} perfilesPorId={perfilesPorId} hoy={hoy} onAbrir={onAbrir} arrastrable={arrastrables && puedeSerParte(pendiente, false)} />
        ))}
      </ul>
      {pendientes.length > SUELTOS_A_LA_VISTA && (
        <Button variant="ghost" size="xs" className="my-1 -ml-2 self-start text-muted-foreground" onClick={() => setTodos(!todos)}>
          {todos ? "Ver menos" : `Ver los ${pendientes.length}`}
        </Button>
      )}
    </div>
  )
}

type Datos = {
  catalogo: Catalogo
  perfilesPorId: Map<string, Perfil>
  ahora: number
}

// La otra forma de ver el tablero: cada funcionalidad (un pendiente con partes) con su avance, agrupadas por producto, y al
// abrir una, sus partes y el asistente. Los pendientes sueltos van en una lista al final de su producto. Arrastrar un suelto a
// una funcionalidad lo hace parte de ella; lo demás se cambia en el detalle de cada pendiente.
export function Funcionalidades({
  funcionalidades,
  sueltos,
  partesPorPadre,
  abierta,
  filtrando,
  onElegir,
  onAbrir,
  onCerrarPadre,
  onHacerParte,
  onOrdenar,
  discusion,
  ...datos
}: Datos & {
  // Las que pasan los filtros del tablero.
  funcionalidades: Pendiente[]
  // Los que pasan los filtros y no son parte de ninguna ni tienen partes.
  sueltos: Pendiente[]
  partesPorPadre: Map<string, Pendiente[]>
  // La que se está viendo (null: la lista).
  abierta: Pendiente | null
  filtrando: boolean
  onElegir: (id: string | null) => void
  onAbrir: (id: string) => void
  onCerrarPadre: (id: string) => void
  onHacerParte: (id: string, padreId: string) => void
  // Acomodar sus partes; con esperas, cada una espera a la anterior.
  onOrdenar: (padreId: string, ids: string[], esperas: boolean) => void
  // El chat de la funcionalidad, para hablar de lo que toca a todas sus partes.
  discusion: (padre: Pendiente) => ReactNode
}) {
  const [arrastrado, setArrastrado] = useState<Pendiente | null>(null)
  const sensores = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } })
  )
  if (abierta) {
    return (
      <Funcionalidad
        key={abierta.id}
        padre={abierta}
        partes={partesPorPadre.get(abierta.id) ?? []}
        onVolver={() => onElegir(null)}
        onAbrir={onAbrir}
        onCerrarPadre={() => onCerrarPadre(abierta.id)}
        onOrdenar={(ids, esperas) => onOrdenar(abierta.id, ids, esperas)}
        discusion={discusion(abierta)}
        {...datos}
      />
    )
  }
  if (funcionalidades.length === 0 && sueltos.length === 0) {
    return (
      <Empty className="border border-dashed p-8">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <ListTree />
          </EmptyMedia>
          <EmptyTitle>{filtrando ? "Nada con esos filtros" : "Todavía no hay funcionalidades"}</EmptyTitle>
          <EmptyDescription>Una funcionalidad es un pendiente con partes: abre uno en el tablero y usa «Dividir en partes».</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }

  // Agrupadas por producto, en el orden del catálogo; lo que no tiene organización, al final.
  const hoy = hoyEnElEquipo(datos.ahora)
  const grupos = [...new Set([...funcionalidades, ...sueltos].map((p) => p.proyecto_id))]
    .map((proyectoId) => ({
      proyectoId,
      lista: funcionalidades.filter((p) => p.proyecto_id === proyectoId),
      susSueltos: sueltos.filter((p) => p.proyecto_id === proyectoId),
      nombre: nombresDe(datos.catalogo, proyectoId),
    }))
    .sort((a, b) => Number(a.proyectoId === null) - Number(b.proyectoId === null) || a.nombre.join(" ").localeCompare(b.nombre.join(" "), "es"))

  return (
    <DndContext
      sensors={sensores}
      collisionDetection={soloZonas}
      // Se desplaza solo muy cerca del borde: si no, la tarjeta de destino se escapa del puntero.
      autoScroll={{ threshold: { x: 0, y: 0.1 } }}
      onDragStart={({ active }) => setArrastrado(sueltos.find((p) => p.id === active.id) ?? null)}
      onDragCancel={() => setArrastrado(null)}
      onDragEnd={({ active, over }) => {
        setArrastrado(null)
        const padreId = padreDeZona(over?.id)
        if (padreId) onHacerParte(String(active.id), padreId)
      }}
    >
    <div className="flex flex-col gap-7">
      {grupos.map(({ proyectoId, lista, susSueltos, nombre }) => (
        <section key={proyectoId ?? "sin"} aria-label={nombre.join(" › ")} className="flex flex-col gap-3">
          <h2 className="m-0 flex items-center gap-1.5 text-sm font-semibold">
            {nombre.length > 1 && <span className="font-normal text-muted-foreground">{nombre[0]} ›</span>} {nombre.at(-1)}
            <span className="rounded-md bg-muted px-2 py-0.5 text-xs font-normal text-muted-foreground tabular-nums">{lista.length + susSueltos.length}</span>
          </h2>
          {lista.length > 0 && (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {lista.map((padre) => (
                <div key={padre.id} className="relative grid">
                  <TarjetaDeFuncionalidad padre={padre} partes={partesPorPadre.get(padre.id) ?? []} onElegir={() => onElegir(padre.id)} {...datos} />
                  <ZonaHacerParte padreId={padre.id} visible={arrastrado !== null} completa />
                </div>
              ))}
            </div>
          )}
          {susSueltos.length > 0 && <Sueltos arrastrables={funcionalidades.length > 0} pendientes={susSueltos} perfilesPorId={datos.perfilesPorId} hoy={hoy} onAbrir={onAbrir} />}
        </section>
      ))}
    </div>
    <DragOverlay dropAnimation={null}>
      {arrastrado && (
        <div className="w-fit max-w-80 cursor-grabbing truncate rounded-lg border bg-card px-3 py-2 text-sm font-medium shadow-lg ring-2 ring-primary">
          <span className="font-normal text-muted-foreground tabular-nums">#{arrastrado.numero}</span> {arrastrado.texto}
        </div>
      )}
    </DragOverlay>
    </DndContext>
  )
}

// [organización, proyecto], [proyecto] o ["Sin organización"].
function nombresDe(catalogo: Catalogo, proyectoId: string | null) {
  const proyecto = catalogo.proyectos.find((p) => p.id === proyectoId)
  if (!proyecto) return ["Sin organización"]
  const organizacion = organizacionDe(catalogo, proyectoId)
  return organizacion ? [organizacion.nombre, proyecto.nombre] : [proyecto.nombre]
}

function TarjetaDeFuncionalidad({
  padre,
  partes,
  perfilesPorId,
  ahora,
  onElegir,
}: Datos & { padre: Pendiente; partes: Pendiente[]; onElegir: () => void }) {
  const avance = avanceDe(padre, partes)
  const hoy = hoyEnElEquipo(ahora)
  const vencidos = partes.filter((p) => estaVencido(p, hoy)).length
  const enEspera = partes.filter((p) => loQueEspera(p).length > 0).length
  const personas = [...new Set(partes.filter((p) => p.estado !== "hecho").flatMap((p) => p.perfil_id ?? []))]
  return (
    <button
      type="button"
      onClick={onElegir}
      className="flex min-w-0 flex-col gap-3 rounded-xl border bg-card p-4 text-left outline-none transition-shadow hover:ring-2 hover:ring-primary/50 focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="text-sm font-semibold break-words">
        <span className="font-normal text-muted-foreground tabular-nums">#{padre.numero}</span> {padre.texto}
      </span>
      <span className="mt-auto flex flex-col gap-1.5">
        <span className="flex items-center justify-between text-xs text-muted-foreground tabular-nums">
          <span>
            {avance.hechas} de {avance.total} completados
          </span>
          {padre.fecha_limite && (
            <span className={cn("flex items-center gap-1 [&_svg]:size-3.5", estaVencido(padre, hoy) && "font-medium text-destructive")}>
              <CalendarClock /> {diaCorto(padre.fecha_limite)}
            </span>
          )}
        </span>
        <Barra avance={avance} />
      </span>
      <span className="flex min-h-5 items-center gap-2 text-xs">
        {vencidos > 0 && <span className="font-medium text-destructive">{vencidos === 1 ? "1 vencido" : `${vencidos} vencidos`}</span>}
        {enEspera > 0 && (
          <span className="flex items-center gap-1 text-amber-700 dark:text-amber-400">
            <Hourglass className="size-3.5" /> {enEspera} en espera
          </span>
        )}
        <span className="ml-auto flex items-center gap-1">
          {personas.slice(0, 4).map((id) => (
            <PerfilAvatar key={id} perfil={perfilesPorId.get(id) ?? null} size="xs" />
          ))}
          {personas.length > 4 && <span className="text-muted-foreground">+{personas.length - 4}</span>}
        </span>
      </span>
    </button>
  )
}

function Funcionalidad({
  padre,
  partes,
  catalogo,
  perfilesPorId,
  ahora,
  onVolver,
  onAbrir,
  onCerrarPadre,
  onOrdenar,
  discusion,
}: Datos & {
  padre: Pendiente
  partes: Pendiente[]
  onVolver: () => void
  onAbrir: (id: string) => void
  onCerrarPadre: () => void
  onOrdenar: (ids: string[], esperas: boolean) => void
  discusion: ReactNode
}) {
  const [filtro, setFiltro] = useState<Filtro>("todos")
  const [pestana, setPestana] = useState<Pestana>(() => (localStorage.getItem(CLAVE_PESTANA) === "discusion" ? "discusion" : "asistente"))
  const avance = avanceDe(padre, partes)
  const hoy = hoyEnElEquipo(ahora)
  const nombre = nombresDe(catalogo, padre.proyecto_id)
  const enLista = ordenarPartes(partes).filter((parte) => filtro === "todos" || filtroDe(parte) === filtro)
  const ocultas = avance.total - partes.length
  // Con un filtro no se ven todas: no se sabría dónde van las demás.
  const acomodable = filtro === "todos" && partes.length > 1

  function elegirPestana(valor: string) {
    const elegida: Pestana = valor === "discusion" ? "discusion" : "asistente"
    setPestana(elegida)
    localStorage.setItem(CLAVE_PESTANA, elegida)
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <nav aria-label="Dónde estás" className="flex flex-wrap items-center gap-1 text-sm text-muted-foreground">
          <Button variant="ghost" size="xs" className="-ml-2 text-muted-foreground" onClick={onVolver}>
            <ArrowLeft /> Funcionalidades
          </Button>
          {nombre.map((parte) => (
            <span key={parte} className="flex items-center gap-1">
              <ChevronRight className="size-3.5" /> {parte}
            </span>
          ))}
        </nav>
        <div className="flex flex-wrap items-start gap-x-4 gap-y-3">
          <div className="flex min-w-0 flex-1 basis-72 flex-col gap-1">
            <h2 className="m-0 text-xl font-bold tracking-tight break-words sm:text-2xl">
              {/* Al pasar por encima avisa que abre su detalle; en pantallas táctiles el aviso se ve siempre. */}
              <button
                type="button"
                onClick={() => onAbrir(padre.id)}
                className="group/titulo cursor-pointer rounded-md text-left underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
              >
                {padre.texto}
                <span className="ml-2 inline-flex items-center gap-1 align-middle text-sm font-medium tracking-normal text-primary opacity-0 transition-opacity group-hover/titulo:opacity-100 group-focus-visible/titulo:opacity-100 [@media(hover:none)]:opacity-100">
                  <ExternalLink className="size-3.5" /> Ver más detalles
                </span>
              </button>
            </h2>
            <p className={cn("m-0 text-sm text-muted-foreground", estaVencido(padre, hoy) && "font-medium text-destructive")}>
              {padre.fecha_limite ? `Fecha objetivo · ${diaConAno(padre.fecha_limite)}` : "Sin fecha objetivo"}
              {estaVencido(padre, hoy) && " · Vencido"}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => onAbrir(padre.id)} title="Su detalle: agregar partes, ponerlas en orden, chat y archivos">
              <ExternalLink /> Abrir #{padre.numero}
            </Button>
          </div>
        </div>
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-[1.35fr_1fr]">
        <section aria-label="Avance del equipo" className="flex min-w-0 flex-col gap-4 rounded-xl border bg-card p-4 sm:p-5">
          <div className="flex items-baseline justify-between gap-3">
            <h3 className="m-0 text-base font-semibold">Avance del equipo</h3>
            <span className="text-sm text-muted-foreground tabular-nums">
              {avance.hechas} de {avance.total} completados
            </span>
          </div>
          <Barra avance={avance} />
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtrar las partes">
            {FILTROS.map(({ id, nombre: titulo }) => (
              <Button key={id} size="xs" variant={filtro === id ? "secondary" : "outline"} aria-pressed={filtro === id} onClick={() => setFiltro(id)}>
                {titulo}
                <span className="text-muted-foreground tabular-nums">{id === "todos" ? partes.length : partes.filter((p) => filtroDe(p) === id).length}</span>
              </Button>
            ))}
            <span className="ml-auto">
              <PasoAPaso partes={partes} onOrdenar={onOrdenar} />
            </span>
          </div>
          {enLista.length === 0 && <p className="m-0 py-4 text-center text-sm text-muted-foreground">{FILTROS.find((f) => f.id === filtro)?.vacio}</p>}
          <ListaOrdenable ids={enLista.map((p) => p.id)} activa={acomodable} onOrdenar={(ids) => onOrdenar(ids, vanPasoAPaso(partes))}>
            <ul className="m-0 flex list-none flex-col divide-y p-0">
              {enLista.map((parte) => (
                <FilaOrdenable key={parte.id} id={parte.id} nombre={`#${parte.numero} ${parte.texto}`} activa={acomodable}>
                  <BotonDeFila pendiente={parte} perfilesPorId={perfilesPorId} hoy={hoy} onAbrir={onAbrir} />
                </FilaOrdenable>
              ))}
            </ul>
          </ListaOrdenable>
          {ocultas > 0 && (
            <p className="m-0 text-xs text-muted-foreground">
              {ocultas === 1 ? "1 parte más que no puedes ver" : `${ocultas} partes más que no puedes ver`} (de un proyecto privado).
            </p>
          )}
        </section>

        {/* En el celular va primero: el asistente es el resumen de lo que sigue. */}
        <section
          aria-label="Asistente y discusión"
          className="order-first flex min-w-0 flex-col overflow-hidden rounded-xl border border-t-2 border-t-primary bg-card lg:order-none"
        >
          <Tabs value={pestana} onValueChange={elegirPestana} className="flex min-h-0 flex-col gap-0">
            <div className="flex items-center border-b px-4 py-2.5">
              <TabsList>
                <TabsTrigger value="asistente" className="px-3">
                  <Sparkles /> Asistente
                </TabsTrigger>
                <TabsTrigger value="discusion" className="px-3">
                  <MessageSquare /> Discusión
                  {padre.num_comentarios > 0 && <span className="text-xs text-muted-foreground tabular-nums">{padre.num_comentarios}</span>}
                </TabsTrigger>
              </TabsList>
            </div>
            <TabsContent value="asistente" className="flex flex-col gap-3 p-4">
              <AsistentePartes
                sinEncabezado
                className="rounded-none border-t-0 bg-transparent p-0"
                padre={padre}
                partes={partes}
                perfilesPorId={perfilesPorId}
                ahora={ahora}
                onAbrir={onAbrir}
                onCerrarPadre={onCerrarPadre}
              />
              <p className="m-0 text-xs text-muted-foreground">Sale de los datos del tablero en este momento; no usa IA ni cambia nada.</p>
            </TabsContent>
            {/* Queda montada aunque no se vea: no pierde lo que se estaba escribiendo ni hasta dónde se leyó. */}
            <TabsContent value="discusion" forceMount className="flex min-h-0 flex-col data-[state=inactive]:hidden lg:h-[34rem]">
              <p className="m-0 border-b px-4 py-2 text-xs text-muted-foreground">
                El chat de #{padre.numero}, para lo que toca a toda la funcionalidad. Cada parte sigue con el suyo.
              </p>
              {discusion}
            </TabsContent>
          </Tabs>
        </section>
      </div>
    </div>
  )
}
