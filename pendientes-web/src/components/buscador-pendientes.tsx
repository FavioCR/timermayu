import { useEffect, useState } from "react"
import { Building2, LoaderCircle, MessageSquare, Search, Text } from "lucide-react"

import { PerfilAvatar } from "@/components/perfil-avatar"
import { Command, CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { api, mensajeDeError, type Organizacion, type Perfil, type Proyecto, type ResultadoDeBusqueda } from "@/lib/api"
import { SIN_ORGANIZACION } from "@/lib/catalogo"
import { COLUMNAS } from "@/lib/estados"

// Radix Select no acepta "" como valor: este es «todas las organizaciones».
const TODAS = "todas"
// Lo que se escribe espera un momento antes de buscar, para no pedir una búsqueda por letra.
const ESPERA_MS = 250

// El buscador: todos los pendientes que uno ve de una organización (la que se está mirando en el tablero, o la que se
// elija aquí), por título, número, descripción o chat; también lo hecho y lo archivado. Se abre con ⌘K o Ctrl+K.
export function BuscadorPendientes({
  abierto,
  onAbiertoChange,
  credenciales,
  organizacionInicial,
  organizaciones,
  hayProyectosSueltos,
  proyectosPorId,
  perfilesPorId,
  onAbrir,
}: {
  abierto: boolean
  onAbiertoChange: (abierto: boolean) => void
  credenciales: string
  // La organización del filtro del tablero (o SIN_ORGANIZACION), si hay una sola; si no, todas.
  organizacionInicial: string | null
  organizaciones: Organizacion[]
  hayProyectosSueltos: boolean
  proyectosPorId: Map<string, Proyecto>
  perfilesPorId: Map<string, Perfil>
  onAbrir: (id: string) => void
}) {
  const [busqueda, setBusqueda] = useState("")
  const [organizacion, setOrganizacion] = useState(organizacionInicial ?? TODAS)
  const [hallazgo, setHallazgo] = useState<{ clave: string; resultados: ResultadoDeBusqueda[]; total: number; error?: string } | null>(null)

  // Cada vez que se abre, empieza vacío y en la organización que se está mirando (al cerrar no se borra, para que no
  // cambie mientras se va).
  const [abiertoAntes, setAbiertoAntes] = useState(abierto)
  if (abierto !== abiertoAntes) {
    setAbiertoAntes(abierto)
    if (abierto) {
      setOrganizacion(organizacionInicial ?? TODAS)
      setBusqueda("")
    }
  }

  const consulta = busqueda.trim()
  const clave = `${organizacion}\n${consulta}`
  useEffect(() => {
    if (!abierto || !consulta) return
    let vigente = true
    const espera = setTimeout(() => {
      const enApi = organizacion === TODAS ? null : organizacion === SIN_ORGANIZACION ? "sin" : organizacion
      api
        .buscar(credenciales, consulta, enApi)
        .then(({ resultados, total }) => vigente && setHallazgo({ clave, resultados, total }))
        .catch((error) => vigente && setHallazgo({ clave, resultados: [], total: 0, error: mensajeDeError(error) }))
    }, ESPERA_MS)
    return () => {
      vigente = false
      clearTimeout(espera)
    }
  }, [abierto, consulta, organizacion, clave, credenciales])

  // Mientras busca lo nuevo sigue a la vista lo último que encontró en la misma organización, para que no parpadee.
  const alDia = hallazgo?.clave === clave
  const actual = alDia || hallazgo?.clave.startsWith(`${organizacion}\n`) ? hallazgo : null
  const buscando = Boolean(consulta) && !alDia
  const dondeBusca =
    organizacion === TODAS
      ? "todas tus organizaciones"
      : organizacion === SIN_ORGANIZACION
        ? "lo que no tiene organización"
        : (organizaciones.find((o) => o.id === organizacion)?.nombre ?? "esta organización")

  return (
    <CommandDialog
      open={abierto}
      onOpenChange={onAbiertoChange}
      title="Buscar pendientes"
      description="Busca en todos los pendientes de una organización: título, número, descripción y chat."
      className="sm:max-w-2xl"
    >
      {/* Busca el servidor (también en la descripción y el chat): la lista no se vuelve a filtrar aquí. */}
      <Command shouldFilter={false} data-seguir="seccion:buscador">
        <div className="flex items-center gap-2 border-b pr-2">
          <div className="min-w-0 flex-1 [&_[data-slot=command-input-wrapper]]:border-b-0">
            <CommandInput placeholder={`Buscar en ${dondeBusca}…`} value={busqueda} onValueChange={setBusqueda} />
          </div>
          <Select value={organizacion} onValueChange={setOrganizacion}>
            <SelectTrigger size="sm" className="max-w-44 shrink-0" aria-label="Organización donde buscar">
              <Building2 />
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="end">
              {organizaciones.map((o) => (
                <SelectItem key={o.id} value={o.id}>
                  {o.nombre}
                </SelectItem>
              ))}
              {hayProyectosSueltos && <SelectItem value={SIN_ORGANIZACION}>Sin organización</SelectItem>}
              <SelectItem value={TODAS}>Todas</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <CommandList className="max-h-[min(60svh,34rem)]">
          {!consulta ? (
            <div className="flex flex-col items-center gap-2 px-6 py-10 text-center text-sm text-muted-foreground">
              <Search className="size-5" />
              <p>
                Escribe para buscar en todos los pendientes de <strong className="font-medium text-foreground">{dondeBusca}</strong>: título,
                número (#12), descripción y chat. También lo hecho.
              </p>
            </div>
          ) : buscando && !actual?.resultados.length ? (
            <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
              <LoaderCircle className="size-4 animate-spin" /> Buscando…
            </div>
          ) : actual?.error ? (
            <div className="px-6 py-10 text-center text-sm text-destructive">{actual.error}</div>
          ) : (
            <>
              {!buscando && <CommandEmpty>Nada con «{consulta}» en {dondeBusca}.</CommandEmpty>}
              {actual && actual.resultados.length > 0 && (
                <CommandGroup
                  heading={
                    buscando
                      ? "Buscando…"
                      : actual.total > actual.resultados.length
                      ? `Los ${actual.resultados.length} más parecidos de ${actual.total}: escribe más para afinar`
                      : `${actual.total} ${actual.total === 1 ? "pendiente" : "pendientes"} en ${dondeBusca}`
                  }
                >
                  {actual.resultados.map((resultado) => (
                    <Resultado
                      key={resultado.id}
                      resultado={resultado}
                      proyectosPorId={proyectosPorId}
                      perfilesPorId={perfilesPorId}
                      conOrganizacion={organizacion === TODAS}
                      organizaciones={organizaciones}
                      onSelect={() => {
                        onAbiertoChange(false)
                        onAbrir(resultado.id)
                      }}
                    />
                  ))}
                </CommandGroup>
              )}
            </>
          )}
        </CommandList>
      </Command>
    </CommandDialog>
  )
}

function Resultado({
  resultado,
  proyectosPorId,
  perfilesPorId,
  conOrganizacion,
  organizaciones,
  onSelect,
}: {
  resultado: ResultadoDeBusqueda
  proyectosPorId: Map<string, Proyecto>
  perfilesPorId: Map<string, Perfil>
  conOrganizacion: boolean
  organizaciones: Organizacion[]
  onSelect: () => void
}) {
  const estado = COLUMNAS.find((columna) => columna.id === resultado.estado)
  const proyecto = resultado.proyecto_id ? proyectosPorId.get(resultado.proyecto_id) : undefined
  const organizacion = conOrganizacion && proyecto?.organizacion_id ? organizaciones.find((o) => o.id === proyecto.organizacion_id) : undefined
  const perfil = resultado.perfil_id ? perfilesPorId.get(resultado.perfil_id) : undefined
  const lugar = [organizacion?.nombre, proyecto?.nombre].filter(Boolean).join(" › ")
  return (
    <CommandItem value={resultado.id} onSelect={onSelect} className="items-start gap-3 py-2">
      <span className="mt-1.5 size-2 shrink-0 rounded-full" style={{ backgroundColor: estado?.color }} title={estado?.name} />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex min-w-0 items-baseline gap-1.5">
          <span className="shrink-0 text-xs text-muted-foreground tabular-nums">#{resultado.numero}</span>
          <span className="truncate font-medium">{resultado.texto}</span>
        </span>
        {resultado.extracto && (
          <span className="flex min-w-0 items-start gap-1.5 text-xs text-muted-foreground [&_svg]:mt-0.5 [&_svg]:size-3 [&_svg]:shrink-0">
            {resultado.donde === "chat" ? <MessageSquare aria-label="En el chat" /> : <Text aria-label="En la descripción" />}
            <span className="line-clamp-2 break-words">{resultado.extracto}</span>
          </span>
        )}
        <span className="truncate text-xs text-muted-foreground">
          {[estado?.name, lugar || "Sin proyecto"].filter(Boolean).join(" · ")}
        </span>
      </span>
      {perfil && <PerfilAvatar perfil={perfil} size="sm" />}
    </CommandItem>
  )
}
