import { useState } from "react"
import { ChevronDown, CornerDownRight, ListTree, Plus, Sparkles, X } from "lucide-react"
import { toast } from "sonner"

import { AsistentePartes, EstadoParte } from "@/components/asistente-partes"
import { FilaOrdenable, ListaOrdenable } from "@/components/lista-ordenable"
import { PasoAPaso } from "@/components/paso-a-paso"
import { PerfilAvatar } from "@/components/perfil-avatar"
import { Button } from "@/components/ui/button"
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command"
import { Input } from "@/components/ui/input"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { diaCorto } from "@/lib/actividad"
import { api, esNoAutorizado, mensajeDeError, type Pendiente, type Perfil } from "@/lib/api"
import { NADIE } from "@/lib/estados"
import { avanceDe, estaVencido, hoyEnElEquipo, loQueEspera, nombrarEsperas, ordenarPartes, senalesDe, vanPasoAPaso, type Avance } from "@/lib/partes"
import { cn } from "@/lib/utils"

// Se recuerda en este navegador si se ocultó el resumen.
const CLAVE_OCULTAR = "pendientes:partes-sin-resumen"

// Elegir un pendiente de una lista, buscándolo por número o título.
function ElegirPendiente({ etiqueta, opciones, onElegir }: { etiqueta: string; opciones: Pendiente[]; onElegir: (id: string) => void }) {
  const [abierto, setAbierto] = useState(false)
  return (
    <Popover open={abierto} onOpenChange={setAbierto}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="sm" className="-ml-2 text-muted-foreground" role="combobox" aria-label={etiqueta} aria-expanded={abierto}>
          <CornerDownRight /> {etiqueta} <ChevronDown />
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
                    onElegir(opcion.id)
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

// Las partes de un pendiente padre: su avance, la lista (cada una es un pendiente con su responsable, que se abre encima)
// y el resumen. Aquí mismo se le agregan partes nuevas, con el proyecto y el área del padre.
export function PartesPendiente({
  credenciales,
  padre,
  partes,
  ocultas,
  sueltos,
  perfiles,
  perfilesPorId,
  agregando,
  onAgregando,
  onAbrir,
  onCreada,
  onAgregarExistente,
  onOrdenar,
  onCerrarPadre,
  onSalir,
}: {
  credenciales: string
  padre: Pendiente
  // Las partes que se ven, y cuántas más tiene que no (de un proyecto privado de otro).
  partes: Pendiente[]
  ocultas: number
  // Los pendientes que se pueden volver parte de este.
  sueltos: Pendiente[]
  perfiles: Perfil[]
  perfilesPorId: Map<string, Perfil>
  // Escribiendo la primera parte de un pendiente que no tenía.
  agregando: boolean
  onAgregando: (agregando: boolean) => void
  onAbrir: (id: string) => void
  onCreada: (nueva: Pendiente & { eligiendoTipo?: boolean }) => void
  onAgregarExistente: (id: string) => void
  // Acomodar las partes; con esperas, cada una espera a la anterior.
  onOrdenar: (ids: string[], esperas: boolean) => void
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

  const { total, hechas } = avanceDe(padre, partes)
  const ordenadas = ordenarPartes(partes)
  const acomodable = partes.length > 1
  const hoy = hoyEnElEquipo(ahora)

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
        <span className="ml-auto flex items-center gap-1">
          <PasoAPaso partes={partes} onOrdenar={onOrdenar} />
          {sinResumen && total > 0 && (
            <Button variant="ghost" size="xs" className="text-muted-foreground" onClick={() => ocultarResumen(false)}>
              <Sparkles /> Ver cómo va
            </Button>
          )}
        </span>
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
        <AsistentePartes
          padre={padre}
          partes={partes}
          perfilesPorId={perfilesPorId}
          ahora={ahora}
          onAbrir={onAbrir}
          onCerrarPadre={onCerrarPadre}
          onOcultar={() => ocultarResumen(true)}
        />
      )}
      <ListaOrdenable ids={ordenadas.map((p) => p.id)} activa={acomodable} onOrdenar={(ids) => onOrdenar(ids, vanPasoAPaso(partes))}>
        <ul className="m-0 flex list-none flex-col p-0">
          {ordenadas.map((parte) => {
            const perfil = parte.perfil_id ? perfilesPorId.get(parte.perfil_id) : undefined
            const graves = senalesDe(parte, perfilesPorId, ahora).filter((senal) => senal.grave)
            return (
              <FilaOrdenable
                key={parte.id}
                id={parte.id}
                nombre={`#${parte.numero} ${parte.texto}`}
                activa={acomodable}
                className="-mx-2 gap-3 rounded-md px-2 py-1.5 hover:bg-muted"
              >
                <PerfilAvatar perfil={perfil ?? null} size="sm" />
                <button
                  type="button"
                  className="flex min-w-0 flex-1 cursor-[inherit] flex-col text-left"
                  onClick={() => onAbrir(parte.id)}
                  title={`Abrir #${parte.numero}`}
                >
                  <span className={cn("truncate text-sm", parte.estado === "hecho" && "text-muted-foreground line-through")}>
                    <span className="text-muted-foreground tabular-nums">#{parte.numero}</span> {parte.texto}
                  </span>
                  <span className="truncate text-xs text-muted-foreground">
                    {perfil?.nombre ?? "Sin responsable"}
                    {parte.fecha_limite && parte.estado !== "hecho" && !estaVencido(parte, hoy) && ` · para el ${diaCorto(parte.fecha_limite)}`}
                    {loQueEspera(parte).length > 0 && ` · espera a ${nombrarEsperas(loQueEspera(parte))}`}
                    {graves.length > 0 && <span className="font-medium text-destructive"> · {graves.map((g) => g.texto).join(" · ")}</span>}
                  </span>
                </button>
                <EstadoParte parte={parte} />
              </FilaOrdenable>
            )
          })}
          {ocultas > 0 && (
            <li className="py-1.5 text-xs text-muted-foreground">
              {ocultas === 1 ? "1 parte más que no puedes ver" : `${ocultas} partes más que no puedes ver`} (de un proyecto privado).
            </li>
          )}
        </ul>
      </ListaOrdenable>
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
      {sueltos.length > 0 && (
        <div>
          <ElegirPendiente etiqueta="Agregar uno que ya existe" opciones={sueltos} onElegir={onAgregarExistente} />
        </div>
      )}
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
  return <ElegirPendiente etiqueta="Hacerlo parte de otro pendiente" opciones={opciones} onElegir={onCambiar} />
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
