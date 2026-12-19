import { useState } from "react"
import { CalendarClock, Check, Hourglass, Plus, X } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command"
import { Input } from "@/components/ui/input"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { diaCorto } from "@/lib/actividad"
import type { CambiosPendiente, Pendiente } from "@/lib/api"
import { diasVencido, estaVencido, hoyEnElEquipo, loQueEspera, nombrarEsperas } from "@/lib/partes"
import { cn } from "@/lib/utils"

// Las filas del detalle: para qué día es y a cuáles espera.
export function CamposDePlazo({
  pendiente,
  candidatos,
  onCambiar,
  onAbrir,
}: {
  pendiente: Pendiente
  // Los pendientes que se ven.
  candidatos: Pendiente[]
  onCambiar: (cambios: CambiosPendiente) => void
  onAbrir: (id: string) => void
}) {
  const hoy = hoyEnElEquipo()
  const vencido = estaVencido(pendiente, hoy)
  const dias = diasVencido(pendiente, hoy)
  return (
    <>
      <dt className="text-muted-foreground">Fecha límite</dt>
      <dd className="flex flex-wrap items-center gap-2">
        <Input
          type="date"
          aria-label="Fecha límite"
          // Cambia cuando cambia desde afuera.
          key={pendiente.fecha_limite ?? "sin"}
          defaultValue={pendiente.fecha_limite ?? ""}
          onBlur={(event) => {
            const nueva = event.currentTarget.value || null
            if (nueva !== pendiente.fecha_limite) onCambiar({ fecha_limite: nueva })
          }}
          className="h-8 w-40"
        />
        {pendiente.fecha_limite && (
          <>
            {vencido && <span className="text-xs font-medium text-destructive">{dias === 1 ? "Venció ayer" : `Venció hace ${dias} días`}</span>}
            {pendiente.estado !== "hecho" && pendiente.fecha_limite === hoy && <span className="text-xs text-muted-foreground">Es hoy</span>}
            <Button variant="ghost" size="icon-xs" aria-label="Quitar la fecha límite" onClick={() => onCambiar({ fecha_limite: null })}>
              <X />
            </Button>
          </>
        )}
      </dd>

      <dt className="self-start pt-1.5 text-muted-foreground">Espera a</dt>
      <dd className="min-w-0">
        <EsperaA pendiente={pendiente} candidatos={candidatos} onCambiar={(ids) => onCambiar({ espera_a: ids })} onAbrir={onAbrir} />
      </dd>
    </>
  )
}

function EsperaA({
  pendiente,
  candidatos,
  onCambiar,
  onAbrir,
}: {
  pendiente: Pendiente
  candidatos: Pendiente[]
  onCambiar: (ids: string[]) => void
  onAbrir: (id: string) => void
}) {
  const [abierto, setAbierto] = useState(false)
  const porId = new Map(candidatos.map((p) => [p.id, p]))
  const ids = pendiente.espera_a.map((e) => e.id)
  const alternar = (id: string) => onCambiar(ids.includes(id) ? ids.filter((otro) => otro !== id) : [...ids, id])
  // Ni a sí mismo, ni a su padre, ni a sus partes; lo ya hecho solo si lo tenía puesto.
  const opciones = candidatos.filter(
    (p) =>
      p.id !== pendiente.id && p.id !== pendiente.padre_id && p.padre_id !== pendiente.id && !p.fecha && (p.estado !== "hecho" || ids.includes(p.id))
  )
  const hermanas = pendiente.padre_id ? opciones.filter((p) => p.padre_id === pendiente.padre_id) : []
  const grupos = [
    { titulo: "Otras partes de lo mismo", lista: hermanas },
    { titulo: hermanas.length > 0 ? "Los demás" : undefined, lista: opciones.filter((p) => !hermanas.includes(p)) },
  ].filter((grupo) => grupo.lista.length > 0)

  return (
    <div className="flex min-w-0 flex-col items-start gap-1">
      {pendiente.espera_a.map((espera) => {
        const otro = porId.get(espera.id)
        return (
          <span key={espera.id} className="flex max-w-full min-w-0 items-center gap-1.5 text-sm">
            {espera.hecha ? (
              <Check className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-label="Hecho" />
            ) : (
              <Hourglass className="size-4 shrink-0 text-amber-600 dark:text-amber-400" aria-label="Falta" />
            )}
            {otro ? (
              <button
                type="button"
                className={cn(
                  "min-w-0 truncate text-left text-primary underline-offset-2 hover:underline",
                  espera.hecha && "text-muted-foreground line-through"
                )}
                onClick={() => onAbrir(otro.id)}
              >
                #{otro.numero} · {otro.texto}
              </button>
            ) : (
              <span className="text-muted-foreground">{espera.numero ? `#${espera.numero}` : "Algo que no ves (de un proyecto privado)"}</span>
            )}
            {otro && (
              <Button
                variant="ghost"
                size="icon-xs"
                className="text-muted-foreground"
                aria-label={`Ya no espera a #${otro.numero}`}
                onClick={() => alternar(otro.id)}
              >
                <X />
              </Button>
            )}
          </span>
        )
      })}
      <Popover open={abierto} onOpenChange={setAbierto}>
        <PopoverTrigger asChild>
          <Button variant="ghost" size="sm" className="-ml-2 text-muted-foreground" role="combobox" aria-label="Agregar un pendiente que espera" aria-expanded={abierto}>
            <Plus /> {ids.length > 0 ? "Agregar otro" : "Algo tiene que estar hecho antes"}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-80 p-0">
          <Command>
            <CommandInput placeholder="Busca por número o título…" />
            <CommandList>
              <CommandEmpty>No hay un pendiente así.</CommandEmpty>
              {grupos.map(({ titulo, lista }) => (
                <CommandGroup key={titulo ?? "todos"} heading={titulo}>
                  {lista.map((opcion) => (
                    <CommandItem key={opcion.id} value={`#${opcion.numero} ${opcion.texto}`} onSelect={() => alternar(opcion.id)}>
                      <Check className={cn("size-4", ids.includes(opcion.id) ? "opacity-100" : "opacity-0")} />
                      <span className="text-muted-foreground tabular-nums">#{opcion.numero}</span>
                      <span className="min-w-0 truncate">{opcion.texto}</span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              ))}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </div>
  )
}

// En la tarjeta: para qué día es (en rojo si ya pasó) y a cuáles espera.
export function PlazoDeTarjeta({ pendiente }: { pendiente: Pendiente }) {
  const esperas = loQueEspera(pendiente)
  const fecha = pendiente.estado !== "hecho" ? pendiente.fecha_limite : null
  if (!fecha && esperas.length === 0) return null
  const vencido = estaVencido(pendiente, hoyEnElEquipo())
  const marca = "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] leading-none font-medium [&_svg]:size-3"
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {fecha && (
        <span
          className={cn(marca, vencido ? "bg-destructive/10 text-destructive" : "bg-muted text-muted-foreground")}
          title={vencido ? "Pasó su fecha límite y no está hecho" : "Fecha límite"}
        >
          <CalendarClock /> {vencido ? `Vencido · ${diaCorto(fecha)}` : diaCorto(fecha)}
        </span>
      )}
      {esperas.length > 0 && (
        <span
          className={cn(marca, "bg-amber-500/15 text-amber-700 dark:text-amber-400")}
          title="En espera: eso tiene que estar hecho antes. Solo avisa; se puede empezar igual."
        >
          <Hourglass /> Espera a {nombrarEsperas(esperas)}
        </span>
      )}
    </div>
  )
}
