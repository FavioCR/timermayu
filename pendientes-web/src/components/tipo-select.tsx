import { Sparkles } from "lucide-react"
import { cn } from "cn"

import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select"
import type { TipoDeArea, TipoTrabajo } from "@/lib/api"
import { tipoDe, useAreasDeTipos, useTiposDelArea } from "@/lib/tipos"

const SIN_TIPO = "sin-tipo"

// La etiqueta del tipo en las tarjetas: "fix" en su color (el del tipo en su área). Uno que ya no existe, en gris.
export function InsigniaTipo({ tipo, areaId, className }: { tipo: TipoTrabajo; areaId: string | null | undefined; className?: string }) {
  const datos = tipoDe(useAreasDeTipos(), areaId, tipo)
  const color = datos?.color ?? "#64748B"
  return (
    <span
      title={datos?.descripcion ?? undefined}
      className={cn("inline-flex shrink-0 items-center px-1.5 py-0.5 font-mono text-[11px] leading-none font-semibold", className)}
      style={{ color, backgroundColor: `color-mix(in oklab, ${color} 16%, transparent)` }}
    >
      {tipo}
    </span>
  )
}

// En lugar del tipo, mientras la IA lo elige para un pendiente recién creado.
export function InsigniaEligiendo({ className }: { className?: string }) {
  return (
    <span
      role="status"
      title="La IA está eligiendo el tipo"
      className={cn("inline-flex shrink-0 items-center gap-1 bg-primary/12 px-1.5 py-0.5 font-mono text-[11px] leading-none text-primary", className)}
    >
      <Sparkles className="size-3 animate-pulse" aria-hidden />
      tipo…
    </span>
  )
}

// Los tipos del área del pendiente (o los que se pasen en `tipos`). Uno que ya tiene y no es de ellos sigue en la lista.
export function TipoSelect({
  valor,
  onCambiar,
  areaId,
  tipos: dados,
  className,
  etiqueta = "Tipo",
  compacto = false,
  vacio,
}: {
  valor: TipoTrabajo | null
  onCambiar: (tipo: TipoTrabajo | null) => void
  areaId: string | null | undefined
  tipos?: TipoDeArea[]
  className?: string
  etiqueta?: string
  // En poco espacio el botón muestra solo "fix", sin la descripción.
  compacto?: boolean
  // Todavía no se eligió (ni siquiera «Sin tipo»): el botón dice esto.
  vacio?: string
}) {
  const areas = useAreasDeTipos()
  const delArea = useTiposDelArea(areaId)
  const deLaLista = dados ?? delArea
  const actual =
    valor && !deLaLista.some((tipo) => tipo.clave === valor)
      ? (tipoDe(areas, areaId, valor) ?? { clave: valor, descripcion: null, color: "#64748B" })
      : null
  const tipos = actual ? [...deLaLista, actual] : deLaLista
  return (
    <Select value={vacio ? "" : (valor ?? SIN_TIPO)} onValueChange={(nuevo) => onCambiar(nuevo === SIN_TIPO ? null : (nuevo as TipoTrabajo))}>
      <SelectTrigger aria-label={etiqueta} size="sm" className={cn(compacto && "[&_[data-descripcion]]:hidden", className)}>
        <SelectValue placeholder={vacio} />
      </SelectTrigger>
      <SelectContent>
        {tipos.map((tipo) => (
          <SelectItem key={tipo.clave} value={tipo.clave}>
            <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: tipo.color }} />
            <span className="font-mono">{tipo.clave}</span>
            {tipo.descripcion && (
              <span data-descripcion className="text-muted-foreground">
                {tipo.descripcion}
              </span>
            )}
          </SelectItem>
        ))}
        {tipos.length > 0 && <SelectSeparator />}
        <SelectItem value={SIN_TIPO}>
          <span className="size-2 shrink-0 rounded-full border border-dashed border-muted-foreground" />
          Sin tipo
        </SelectItem>
      </SelectContent>
    </Select>
  )
}
