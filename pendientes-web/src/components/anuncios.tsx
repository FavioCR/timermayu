import { useEffect, useState, type KeyboardEvent } from "react"
import { Bot, Check, ChevronDown, Megaphone, MoreVertical, Pencil, Pin, PinOff, Send, Trash2, UsersRound } from "lucide-react"
import { HoverCard } from "radix-ui"
import { cn } from "cn"

import { PerfilAvatar } from "@/components/perfil-avatar"
import { TextoConFormato } from "@/components/texto-con-formato"
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { fechaCompleta, haceCuanto } from "@/lib/actividad"
import { api, esNoAutorizado, mensajeDeError, type Anuncio, type Area, type Perfil } from "@/lib/api"
import { tituloDeAnuncio } from "@/lib/anuncios"
import { avisarEnEstaPestana } from "@/lib/cambios"

// Las áreas de un anuncio, por nombre: «Marketing, Operaciones»; ninguna, null (todo el equipo).
const nombresDeAreas = (anuncio: Anuncio, areasPorId: Map<string, Area>) =>
  anuncio.areas.length ? anuncio.areas.map((id) => areasPorId.get(id)?.nombre ?? "").filter(Boolean).join(", ") : null
const MAX_ANUNCIO = 5000

type Props = {
  credenciales: string
  anuncios: Anuncio[]
  onAnuncios: (cambio: (actuales: Anuncio[]) => Anuncio[]) => void
  yo: string | null
  areas: Area[]
  // El área que se está viendo en el tablero: un anuncio nuevo es para ella (null: para todos).
  areaPorDefecto: string | null
  perfilesPorId: Map<string, Perfil>
  onSalir: () => void
}

// Los fijados que son para todos o para un área de quien entró: se ven arriba del tablero hasta que alguien los suelte.
export function AnunciosFijados({ anuncios, areasPorId, onAbrir }: { anuncios: Anuncio[]; areasPorId: Map<string, Area>; onAbrir: () => void }) {
  if (anuncios.length === 0) return null
  return (
    <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-label="Anuncios fijados">
      {anuncios.map((anuncio) => {
        const area = nombresDeAreas(anuncio, areasPorId)
        return (
          <li key={anuncio.id}>
            <button
              type="button"
              onClick={onAbrir}
              className={cn(
                "flex w-full items-center gap-3 rounded-xl border px-4 py-2.5 text-left text-sm outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50",
                anuncio.para_mi && !anuncio.leido ? "border-primary/40 bg-primary/10" : "bg-card"
              )}
            >
              <Pin className="size-4 shrink-0 text-primary" />
              <span className="min-w-0 flex-1 truncate">
                <span className="font-medium">{tituloDeAnuncio(anuncio.texto)}</span>
                <span className="text-muted-foreground">
                  {" · "}
                  {anuncio.autor}
                  {area && ` · para ${area}`}
                </span>
              </span>
              {anuncio.para_mi && !anuncio.leido && <span className="size-2 shrink-0 rounded-full bg-primary" aria-label="Sin leer" />}
            </button>
          </li>
        )
      })}
    </ul>
  )
}

// Los anuncios para uno que todavía no leyó, encima de todo al entrar (y si llega otro mientras tanto): no se cierra
// hasta marcar «Entendido», que los deja leídos (también su aviso en la campana).
export function AnunciosSinLeer({
  credenciales,
  yo,
  anuncios,
  areasPorId,
  perfilesPorId,
  onAnuncios,
}: {
  credenciales: string
  yo: string
  // Los que son para quien entró y no leyó, del más viejo al más nuevo.
  anuncios: Anuncio[]
  areasPorId: Map<string, Area>
  perfilesPorId: Map<string, Perfil>
  onAnuncios: (cambio: (actuales: Anuncio[]) => Anuncio[]) => void
}) {
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState("")

  async function entendido() {
    const ids = anuncios.map((anuncio) => anuncio.id)
    setGuardando(true)
    try {
      await api.anuncios.leidos(credenciales, ids)
      const ahora = new Date().toISOString()
      onAnuncios((actuales) =>
        actuales.map((anuncio) =>
          ids.includes(anuncio.id) ? { ...anuncio, leido: true, lecturas: [...anuncio.lecturas, { perfil_id: yo, leido_en: ahora }] } : anuncio
        )
      )
      setError("")
      avisarEnEstaPestana({ tipo: "anuncios" })
    } catch (err) {
      setError(mensajeDeError(err))
    } finally {
      setGuardando(false)
    }
  }

  return (
    <AlertDialog open={anuncios.length > 0}>
      <AlertDialogContent
        className="flex max-h-[min(44rem,88svh)] flex-col data-[size=default]:max-w-[calc(100%-2rem)] data-[size=default]:sm:max-w-xl"
        onEscapeKeyDown={(event) => event.preventDefault()}
      >
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-center gap-2">
            <Megaphone className="size-5 text-primary" /> {anuncios.length === 1 ? "Un anuncio para ti" : `${anuncios.length} anuncios para ti`}
          </AlertDialogTitle>
          <AlertDialogDescription>Léelos y marca «Entendido» para seguir.</AlertDialogDescription>
        </AlertDialogHeader>
        <ul className="-mx-1 m-0 flex min-h-0 flex-1 list-none flex-col gap-3 overflow-y-auto p-1">
          {anuncios.map((anuncio) => {
            const area = nombresDeAreas(anuncio, areasPorId)
            return (
              <li key={anuncio.id} className="flex flex-col gap-2 rounded-xl border bg-card p-4">
                <div className="flex items-center gap-2.5">
                  <PerfilAvatar perfil={anuncio.perfil_id ? perfilesPorId.get(anuncio.perfil_id) : undefined} size="sm" />
                  <p className="m-0 min-w-0 flex-1 text-sm">
                    <span className="font-medium">{anuncio.autor}</span>
                    <span className="text-xs text-muted-foreground">
                      {" · para "}
                      {area ?? "todo el equipo"}
                      {" · "}
                      <time dateTime={anuncio.creado_en} title={fechaCompleta.format(new Date(anuncio.creado_en))}>
                        {haceCuanto(anuncio.creado_en)}
                      </time>
                    </span>
                  </p>
                  {anuncio.fijado && <Pin className="size-4 shrink-0 text-primary" aria-label="Fijado" />}
                </div>
                <TextoConFormato texto={anuncio.texto} hoja={(linea) => linea} mio={false} className="text-sm" />
              </li>
            )
          })}
        </ul>
        {error && <p className="m-0 text-sm text-destructive">{error}</p>}
        <AlertDialogFooter>
          <Button disabled={guardando} onClick={entendido} autoFocus>
            <Check /> Entendido
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

// Quiénes ya lo leyeron y a quiénes les falta, al pasar por encima de "Leído por…".
function Lecturas({ anuncio, perfilesPorId }: { anuncio: Anuncio; perfilesPorId: Map<string, Perfil> }) {
  const leyeron = anuncio.lecturas.map((lectura) => lectura.perfil_id)
  const faltan = anuncio.destinatarios.filter((id) => !leyeron.includes(id))
  if (anuncio.destinatarios.length === 0) return null
  const lista = (ids: string[]) => (
    <ul className="m-0 flex list-none flex-col gap-1 p-0">
      {ids.map((id) => (
        <li key={id} className="flex items-center gap-1.5 text-sm">
          <PerfilAvatar perfil={perfilesPorId.get(id)} size="xs" /> {perfilesPorId.get(id)?.nombre ?? "Alguien"}
        </li>
      ))}
    </ul>
  )
  return (
    <HoverCard.Root openDelay={150}>
      <HoverCard.Trigger asChild>
        <button type="button" className="inline-flex items-center gap-1 rounded text-xs text-muted-foreground underline-offset-2 hover:underline">
          <Check className="size-3" /> Leído por {leyeron.length} de {anuncio.destinatarios.length}
        </button>
      </HoverCard.Trigger>
      <HoverCard.Portal>
        <HoverCard.Content
          side="top"
          align="start"
          className="z-50 flex max-h-72 w-60 flex-col gap-3 overflow-y-auto rounded-lg border bg-popover p-3 text-popover-foreground shadow-md"
        >
          {leyeron.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <p className="m-0 text-xs font-medium text-muted-foreground">Lo leyeron</p>
              {lista(leyeron)}
            </div>
          )}
          {faltan.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <p className="m-0 text-xs font-medium text-muted-foreground">Les falta leerlo</p>
              {lista(faltan)}
            </div>
          )}
        </HoverCard.Content>
      </HoverCard.Portal>
    </HoverCard.Root>
  )
}

// Anuncios para todo el equipo o para un área: cualquiera publica, les llega a la campana (y al correo) a quienes van
// dirigidos y se ve quién ya los leyó. Al abrir esta ventana, los que son para uno quedan leídos.
export function AnunciosDialog({ abierto, onAbiertoChange, ...props }: Props & { abierto: boolean; onAbiertoChange: (abierto: boolean) => void }) {
  return (
    <Dialog open={abierto} onOpenChange={onAbiertoChange}>
      <DialogContent className="flex max-h-[min(48rem,92svh)] flex-col gap-4 sm:max-w-2xl">
        {/* Solo existe con la ventana abierta: al volver a abrirla empieza de cero. */}
        <Contenido {...props} />
      </DialogContent>
    </Dialog>
  )
}

function Contenido({ credenciales, anuncios, onAnuncios, yo, areas, areaPorDefecto, perfilesPorId, onSalir }: Props) {
  const [texto, setTexto] = useState("")
  // Para qué áreas (ninguna: todo el equipo). Se marcan y desmarcan varias.
  const [para, setPara] = useState<string[]>(() => (areaPorDefecto && areas.some((area) => area.id === areaPorDefecto) ? [areaPorDefecto] : []))
  const paraElegidas = areas.filter((area) => para.includes(area.id))
  const [fijar, setFijar] = useState(false)
  const [editando, setEditando] = useState<{ id: string; texto: string } | null>(null)
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState("")
  // Los que eran nuevos al abrir: se marcan leídos enseguida, pero se siguen resaltando mientras la ventana está abierta.
  const [nuevos, setNuevos] = useState<ReadonlySet<string>>(() => new Set())
  const areasPorId = new Map(areas.map((area) => [area.id, area]))

  // Con la ventana abierta, lo que llega para uno queda leído (y resaltado como nuevo hasta cerrarla).
  useEffect(() => {
    if (!yo) return
    const ids = anuncios.filter((anuncio) => anuncio.para_mi && !anuncio.leido).map((anuncio) => anuncio.id)
    if (ids.length === 0) return
    api.anuncios.leidos(credenciales, ids).then(
      () => {
        setNuevos((actuales) => new Set([...actuales, ...ids]))
        // Su aviso en la campana también quedó leído.
        avisarEnEstaPestana({ tipo: "anuncios" })
        const ahora = new Date().toISOString()
        onAnuncios((actuales) =>
          actuales.map((anuncio) =>
            ids.includes(anuncio.id) && !anuncio.leido
              ? { ...anuncio, leido: true, lecturas: [...anuncio.lecturas, { perfil_id: yo, leido_en: ahora }] }
              : anuncio
          )
        )
      },
      () => {}
    )
  }, [yo, anuncios, credenciales, onAnuncios])

  async function intentar(trabajo: () => Promise<void>) {
    try {
      await trabajo()
      setError("")
      return true
    } catch (err) {
      if (esNoAutorizado(err)) onSalir()
      else setError(mensajeDeError(err))
      return false
    }
  }

  const reemplazar = (nuevo: Anuncio) => onAnuncios((actuales) => actuales.map((anuncio) => (anuncio.id === nuevo.id ? nuevo : anuncio)))
  // Los fijados primero; dentro de cada grupo, lo más nuevo arriba.
  const ordenar = (lista: Anuncio[]) => [...lista].sort((a, b) => Number(b.fijado) - Number(a.fijado) || b.creado_en.localeCompare(a.creado_en))

  async function publicar() {
    if (!texto.trim() || enviando) return
    setEnviando(true)
    const listo = await intentar(async () => {
      const nuevo = await api.anuncios.publicar(credenciales, { texto, areas: paraElegidas.map((area) => area.id), fijado: fijar })
      onAnuncios((actuales) => ordenar([nuevo, ...actuales.filter((anuncio) => anuncio.id !== nuevo.id)]))
    })
    setEnviando(false)
    if (listo) {
      setTexto("")
      setFijar(false)
    }
  }

  const cambiarFijado = (anuncio: Anuncio) =>
    intentar(async () => {
      const nuevo = await api.anuncios.actualizar(credenciales, anuncio.id, { fijado: !anuncio.fijado })
      onAnuncios((actuales) => ordenar(actuales.map((a) => (a.id === nuevo.id ? nuevo : a))))
    })

  async function guardarEdicion() {
    if (!editando?.texto.trim()) return
    const listo = await intentar(async () => reemplazar(await api.anuncios.actualizar(credenciales, editando.id, { texto: editando.texto })))
    if (listo) setEditando(null)
  }

  const borrar = (anuncio: Anuncio) =>
    intentar(async () => {
      await api.anuncios.borrar(credenciales, anuncio.id)
      onAnuncios((actuales) => actuales.filter((a) => a.id !== anuncio.id))
    })

  const conAtajo = (accion: () => void) => (event: KeyboardEvent) => {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault()
      accion()
    }
  }

  const destinoDe = (anuncio: Anuncio) => {
    const suyas = anuncio.areas.flatMap((id) => areasPorId.get(id) ?? [])
    return suyas.length ? (
      <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
        {suyas.map((area) => (
          <span key={area.id} className="inline-flex items-center gap-1">
            <span className="size-2 rounded-full" style={{ backgroundColor: area.color }} /> {area.nombre}
          </span>
        ))}
      </span>
    ) : (
      <span className="inline-flex items-center gap-1">
        <UsersRound className="size-3" /> Todo el equipo
      </span>
    )
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <Megaphone className="size-5 text-primary" /> Anuncios
        </DialogTitle>
        <DialogDescription>Avisos para todo el equipo o para una o varias áreas. Les llegan a la campana y se ve quién ya los leyó.</DialogDescription>
      </DialogHeader>

      <div className="flex flex-col gap-2 rounded-xl border bg-card p-3">
        <Textarea
          aria-label="Nuevo anuncio"
          placeholder={"Escribe un anuncio… La primera línea es el título.\nAcepta **negrita**, listas con - y [enlaces](https://…)."}
          className="min-h-24 resize-y"
          value={texto}
          maxLength={MAX_ANUNCIO}
          onChange={(event) => setTexto(event.target.value)}
          onKeyDown={conAtajo(publicar)}
        />
        <div className="flex flex-wrap items-center gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" aria-label="Para quién" className="max-w-72 min-w-44 justify-start">
                {paraElegidas.length === 0 ? (
                  <>
                    <UsersRound /> Todo el equipo
                  </>
                ) : (
                  <>
                    <span className="flex shrink-0 -space-x-0.5">
                      {paraElegidas.map((area) => (
                        <span key={area.id} className="size-2.5 rounded-full ring-1 ring-card" style={{ backgroundColor: area.color }} />
                      ))}
                    </span>
                    <span className="truncate">{paraElegidas.map((area) => area.nombre).join(", ")}</span>
                  </>
                )}
                <ChevronDown className="ml-auto text-muted-foreground" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="min-w-52">
              <DropdownMenuCheckboxItem checked={paraElegidas.length === 0} onCheckedChange={() => setPara([])}>
                <UsersRound /> Todo el equipo
              </DropdownMenuCheckboxItem>
              <DropdownMenuSeparator />
              {areas.map((area) => (
                <DropdownMenuCheckboxItem
                  key={area.id}
                  checked={para.includes(area.id)}
                  // Sigue abierto para marcar varias.
                  onSelect={(event) => event.preventDefault()}
                  onCheckedChange={(marcada) => setPara((antes) => (marcada ? [...antes, area.id] : antes.filter((id) => id !== area.id)))}
                >
                  <span className="size-2.5 rounded-full" style={{ backgroundColor: area.color }} /> {area.nombre}
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <Switch checked={fijar} onCheckedChange={setFijar} aria-label="Fijarlo arriba del tablero" /> Fijar arriba
          </label>
          <Button className="ml-auto" size="sm" disabled={!texto.trim() || enviando} onClick={publicar}>
            <Send /> Publicar
          </Button>
        </div>
      </div>

      {error && <p className="m-0 text-sm text-destructive">{error}</p>}

      <ul className="-mx-1 m-0 flex min-h-0 flex-1 list-none flex-col gap-3 overflow-y-auto p-1">
        {anuncios.length === 0 && (
          <li className="rounded-lg border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
            Todavía no hay anuncios. Publica el primero: un feriado, una reunión, una regla nueva…
          </li>
        )}
        {anuncios.map((anuncio) => {
          const autor = anuncio.perfil_id ? perfilesPorId.get(anuncio.perfil_id) : undefined
          const mio = Boolean(yo) && anuncio.perfil_id === yo
          return (
            <li
              key={anuncio.id}
              className={cn("flex flex-col gap-2 rounded-xl border p-4", nuevos.has(anuncio.id) ? "border-primary/40 bg-primary/8" : "bg-card")}
            >
              <div className="flex items-start gap-2.5">
                <PerfilAvatar perfil={autor} size="sm" />
                <div className="min-w-0 flex-1">
                  <p className="m-0 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
                    <span className="font-medium">{anuncio.autor}</span>
                    {anuncio.via && (
                      <span className="inline-flex items-center gap-0.5 text-xs text-muted-foreground" title="Lo publicó un agente en su nombre">
                        <Bot className="size-3" /> vía {anuncio.via}
                      </span>
                    )}
                    <span className="text-xs text-muted-foreground">para {destinoDe(anuncio)}</span>
                  </p>
                  <p className="m-0 text-xs text-muted-foreground">
                    <time dateTime={anuncio.creado_en} title={fechaCompleta.format(new Date(anuncio.creado_en))}>
                      {haceCuanto(anuncio.creado_en)}
                    </time>
                    {anuncio.editado_en && " · editado"}
                  </p>
                </div>
                {anuncio.fijado && (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-primary/15 px-2 py-0.5 text-xs text-primary">
                    <Pin className="size-3" /> Fijado
                  </span>
                )}
                {nuevos.has(anuncio.id) && (
                  <span className="shrink-0 rounded-full bg-primary px-2 py-0.5 text-xs text-primary-foreground">Nuevo</span>
                )}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon-sm" className="-my-1 shrink-0 text-muted-foreground" aria-label="Opciones del anuncio">
                      <MoreVertical />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="min-w-48">
                    <DropdownMenuItem onSelect={() => cambiarFijado(anuncio)}>
                      {anuncio.fijado ? (
                        <>
                          <PinOff /> Soltar de arriba
                        </>
                      ) : (
                        <>
                          <Pin /> Fijar arriba
                        </>
                      )}
                    </DropdownMenuItem>
                    {mio && (
                      <>
                        <DropdownMenuItem onSelect={() => setEditando({ id: anuncio.id, texto: anuncio.texto })}>
                          <Pencil /> Editar
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem variant="destructive" onSelect={() => borrar(anuncio)}>
                          <Trash2 /> Borrar
                        </DropdownMenuItem>
                      </>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
              {editando?.id === anuncio.id ? (
                <div className="flex flex-col gap-2">
                  <Textarea
                    autoFocus
                    aria-label="Editar el anuncio"
                    className="min-h-24 resize-y"
                    value={editando.texto}
                    maxLength={MAX_ANUNCIO}
                    onChange={(event) => setEditando({ id: anuncio.id, texto: event.target.value })}
                    onKeyDown={conAtajo(guardarEdicion)}
                  />
                  <div className="flex justify-end gap-2">
                    <Button variant="ghost" size="sm" onClick={() => setEditando(null)}>
                      Cancelar
                    </Button>
                    <Button size="sm" disabled={!editando.texto.trim()} onClick={guardarEdicion}>
                      Guardar
                    </Button>
                  </div>
                </div>
              ) : (
                <TextoConFormato texto={anuncio.texto} hoja={(linea) => linea} mio={false} className="text-sm" />
              )}
              <Lecturas anuncio={anuncio} perfilesPorId={perfilesPorId} />
            </li>
          )
        })}
      </ul>
    </>
  )
}
