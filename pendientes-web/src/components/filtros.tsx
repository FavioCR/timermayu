import type { ComponentProps, ReactNode } from "react"
import { Check, ChevronDown, CircleDashed, LayoutGrid, Lock, Settings2, UserRound } from "lucide-react"
import { cn } from "cn"

import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import type { Area, Organizacion, Perfil } from "@/lib/api"

const FOCO = "outline-none focus-visible:ring-3 focus-visible:ring-ring/50"

export function Contador({ valor }: { valor: number }) {
  return <span className="rounded-md bg-muted px-1.5 py-0.5 text-xs leading-none tabular-nums text-muted-foreground">{valor}</span>
}

// Un filtro que es un solo botón: los comprimidos, los tipos y etiquetas, los urgentes. Pintado cuando filtra.
export function Filtro({ activo, className, children, ...props }: { activo: boolean } & ComponentProps<"button">) {
  return (
    <button
      type="button"
      aria-pressed={activo}
      className={cn(
        "inline-flex h-9 shrink-0 items-center gap-2 rounded-lg px-2.5 text-sm font-medium whitespace-nowrap text-muted-foreground transition-colors hover:bg-accent hover:text-foreground [&_svg]:size-4 [&_svg]:shrink-0",
        FOCO,
        activo && "bg-primary/15 text-foreground hover:bg-primary/20",
        className
      )}
      {...props}
    >
      {children}
    </button>
  )
}

// En el celular, cada grupo en una línea que se desliza de lado; en pantallas grandes, en varias si no cabe.
export function FilaDeFiltros({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      role="group"
      className={cn(
        "flex min-w-0 flex-wrap items-center gap-2 max-sm:-mx-4 max-sm:flex-nowrap max-sm:overflow-x-auto max-sm:px-4 max-sm:py-1 max-sm:[scrollbar-width:none]",
        className
      )}
      {...props}
    />
  )
}

function Pestana({ activa, children, ...props }: { activa: boolean } & ComponentProps<"button">) {
  return (
    <button
      type="button"
      aria-pressed={activa}
      className={cn(
        "inline-flex h-10 items-center gap-2 rounded-md text-sm whitespace-nowrap transition-colors [&_svg]:size-3.5",
        FOCO,
        activa ? "font-semibold text-foreground" : "font-medium text-muted-foreground hover:text-foreground"
      )}
      {...props}
    >
      {children}
    </button>
  )
}

const CON_LINEA = "relative flex shrink-0 items-center gap-2 after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:rounded-full"

// Las organizaciones como pestañas: el nombre deja solo esa; su casilla, del color de la organización, la suma o la quita.
export function PestanasDeOrganizacion({
  opciones,
  elegidas,
  total,
  onSolo,
  onAlternar,
}: {
  // Sin organización (null): los proyectos sueltos.
  opciones: { clave: string; organizacion: Organizacion | null; cantidad: number }[]
  elegidas: string[]
  total: number
  onSolo: (clave: string | null) => void
  onAlternar: (clave: string) => void
}) {
  return (
    <FilaDeFiltros aria-label="Filtrar por organización" className="gap-x-5 gap-y-0 max-sm:py-0">
      <span className={cn(CON_LINEA, elegidas.length === 0 && "after:bg-primary")}>
        <Pestana activa={elegidas.length === 0} onClick={() => onSolo(null)}>
          Todas <Contador valor={total} />
        </Pestana>
      </span>
      {opciones.map(({ clave, organizacion, cantidad }) => {
        const elegida = elegidas.includes(clave)
        const nombre = organizacion?.nombre ?? "Sin organización"
        const color = organizacion?.color ?? "var(--muted-foreground)"
        return (
          <span key={clave} className={cn(CON_LINEA, elegida && "after:bg-primary")}>
            <button
              type="button"
              role="checkbox"
              aria-checked={elegida}
              aria-label={elegida ? `Quitar ${nombre} del filtro` : `Sumar ${nombre} al filtro`}
              title={elegida ? `Quitar ${nombre}` : `Ver también ${nombre}`}
              // La zona que se toca es más grande que el dibujo.
              className={cn("relative -mr-0.5 flex size-4 items-center justify-center rounded-[4px] border-2 text-white before:absolute before:-inset-2", FOCO)}
              style={{ borderColor: color, backgroundColor: elegida ? color : undefined }}
              onClick={() => onAlternar(clave)}
            >
              {elegida && <Check className="size-3 stroke-4" />}
            </button>
            <Pestana activa={elegida} title={`Ver solo ${nombre}`} onClick={() => onSolo(clave)}>
              {nombre}
              {organizacion && !organizacion.compartida && <Lock aria-label="Privada" />}
              <Contador valor={cantidad} />
            </Pestana>
          </span>
        )
      })}
    </FilaDeFiltros>
  )
}

// Un proyecto: se marca y desmarca, y se pueden elegir varios.
export function Pildora({ activa, children, ...props }: { activa: boolean } & ComponentProps<"button">) {
  return (
    <button
      type="button"
      aria-pressed={activa}
      className={cn(
        "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-transparent px-3 text-sm font-medium whitespace-nowrap transition-colors [&_svg]:size-3.5",
        FOCO,
        activa ? "border-primary/60 bg-primary/15 text-foreground hover:bg-primary/20" : "bg-muted text-foreground/85 hover:bg-accent"
      )}
      {...props}
    >
      {children}
    </button>
  )
}

// Lo mínimo que distingue a cada persona: su inicial o, si otra la comparte, sus dos primeras letras.
const siglaEntre = (nombre: string, todas: Perfil[]) => {
  const inicial = nombre.slice(0, 1).toUpperCase()
  return todas.filter((otra) => otra.nombre.slice(0, 1).toUpperCase() === inicial).length > 1 ? inicial + nombre.slice(1, 2).toLowerCase() : inicial
}

// Las personas por su avatar, como en Jira: se tocan una o varias. La elegida dice su nombre y cuántos tiene.
export function AvataresDePersonas({
  personas,
  elegidas,
  cantidades,
  claveNadie,
  etiqueta,
  onAlternar,
  children,
}: {
  personas: Perfil[]
  elegidas: string[]
  cantidades: Map<string, number>
  claveNadie: string
  etiqueta: string
  onAlternar: (clave: string) => void
  children?: ReactNode
}) {
  return (
    <FilaDeFiltros aria-label={etiqueta} className="gap-1.5">
      {[...personas, null].map((perfil) => {
        const clave = perfil?.id ?? claveNadie
        const nombre = perfil?.nombre ?? "Sin asignar"
        const cantidad = cantidades.get(clave) ?? 0
        const elegida = elegidas.includes(clave)
        return (
          <button
            key={clave}
            type="button"
            aria-pressed={elegida}
            aria-label={`${nombre}, ${cantidad === 1 ? "1 pendiente" : `${cantidad} pendientes`}`}
            title={`${nombre} · ${cantidad}`}
            onClick={() => onAlternar(clave)}
            className={cn(
              "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-transparent p-0.5 text-sm font-medium whitespace-nowrap transition hover:bg-accent",
              FOCO,
              elegida ? "border-primary/60 bg-primary/15 pr-2.5 hover:bg-primary/20" : elegidas.length > 0 && "opacity-60 hover:opacity-100"
            )}
          >
            {perfil ? (
              <span className="flex size-7.5 items-center justify-center rounded-full text-xs font-semibold text-white" style={{ backgroundColor: perfil.color }}>
                {siglaEntre(perfil.nombre, personas)}
              </span>
            ) : (
              <span className="flex size-7.5 items-center justify-center rounded-full border border-dashed border-muted-foreground/60 text-muted-foreground">
                <UserRound className="size-3.5" />
              </span>
            )}
            {elegida && (
              <>
                {nombre} <Contador valor={cantidad} />
              </>
            )}
          </button>
        )
      })}
      {children}
    </FilaDeFiltros>
  )
}

// Las áreas, en una lista con casillas que sigue abierta mientras se marcan varias.
export function MenuDeAreas({
  areas,
  elegidas,
  cantidades,
  total,
  claveSinArea,
  mias,
  onElegir,
  onAdministrar,
}: {
  areas: Area[]
  elegidas: string[]
  cantidades: Map<string, number>
  total: number
  claveSinArea: string
  mias: Area[]
  onElegir: (clave: string | null) => void
  onAdministrar: () => void
}) {
  const conSinArea = (cantidades.get(claveSinArea) ?? 0) > 0 || elegidas.includes(claveSinArea)
  const nombres = [...areas.filter((area) => elegidas.includes(area.id)).map((area) => area.nombre), ...(elegidas.includes(claveSinArea) ? ["Sin área"] : [])]
  const numero = (valor: number) => <span className="ml-auto pl-4 text-xs tabular-nums text-muted-foreground">{valor}</span>
  const seguirAbierta = (event: Event) => event.preventDefault()
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="h-9 gap-1.5 px-2.5 font-normal text-muted-foreground" aria-label={`Área: ${nombres.join(", ") || "todas"}`}>
          Área <span className="max-w-44 truncate font-semibold text-foreground">{nombres.length > 2 ? `${nombres.length} áreas` : nombres.join(", ") || "Todas"}</span>
          <ChevronDown />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-60">
        <DropdownMenuCheckboxItem checked={elegidas.length === 0} onSelect={seguirAbierta} onCheckedChange={() => onElegir(null)}>
          <LayoutGrid className="text-muted-foreground" /> Todas las áreas {numero(total)}
        </DropdownMenuCheckboxItem>
        <DropdownMenuSeparator />
        {areas.map((area) => (
          <DropdownMenuCheckboxItem key={area.id} checked={elegidas.includes(area.id)} onSelect={seguirAbierta} onCheckedChange={() => onElegir(area.id)}>
            <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: area.color }} /> {area.nombre}
            {mias.includes(area) && <span className="text-xs text-muted-foreground">tu área</span>}
            {numero(cantidades.get(area.id) ?? 0)}
          </DropdownMenuCheckboxItem>
        ))}
        {conSinArea && (
          <DropdownMenuCheckboxItem checked={elegidas.includes(claveSinArea)} onSelect={seguirAbierta} onCheckedChange={() => onElegir(claveSinArea)}>
            <CircleDashed className="text-muted-foreground" /> Sin área {numero(cantidades.get(claveSinArea) ?? 0)}
          </DropdownMenuCheckboxItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={onAdministrar}>
          <Settings2 /> Quiénes están en cada área
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
