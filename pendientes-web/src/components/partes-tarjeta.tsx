import { useState, type ComponentProps } from "react"
import { ChevronDown } from "lucide-react"

import { PerfilAvatar } from "@/components/perfil-avatar"
import type { Pendiente, Perfil } from "@/lib/api"
import { COLUMNAS } from "@/lib/estados"
import { avanceDe, estaVencido, hoyEnElEquipo, loQueEspera, ordenarPartes } from "@/lib/partes"
import { cn } from "@/lib/utils"

// En el tablero agrupado, la tarjeta de una funcionalidad: su avance, lo que llama la atención de sus partes (que ya no
// tienen tarjeta propia) y, al desplegarla, la lista. Tocar una parte abre su detalle.
export function PartesDeTarjeta({
  padre,
  partes,
  perfilesPorId,
  yo,
  esDelFiltro,
  onAbrir,
  botonProps,
}: {
  padre: Pendiente
  partes: Pendiente[]
  perfilesPorId: Map<string, Perfil>
  yo: string | null
  // Con personas elegidas en el filtro, las partes de las demás se ven apagadas.
  esDelFiltro: (parte: Pendiente) => boolean
  onAbrir: (id: string) => void
  botonProps: ComponentProps<"button">
}) {
  const [abierta, setAbierta] = useState(false)
  const avance = avanceDe(padre, partes)
  const completo = avance.hechas === avance.total
  const hoy = hoyEnElEquipo()
  const cuantas = (cumple: (parte: Pendiente) => boolean) => partes.filter(cumple).length
  const urgentes = cuantas((p) => p.urgente_en !== null && p.estado !== "hecho")
  const rebotadas = cuantas((p) => p.rebotado_en !== null)
  const vencidas = cuantas((p) => estaVencido(p, hoy))
  const enEspera = cuantas((p) => loQueEspera(p).length > 0)
  const porRevisar = cuantas((p) => yo !== null && p.revisiones.some((r) => r.revisor_id === yo))
  const senales = [
    porRevisar > 0 && { texto: `${porRevisar} por revisar`, clase: "font-medium text-primary" },
    urgentes > 0 && { texto: urgentes === 1 ? "1 urgente" : `${urgentes} urgentes`, clase: "font-medium text-destructive" },
    rebotadas > 0 && { texto: rebotadas === 1 ? "1 rebotada" : `${rebotadas} rebotadas`, clase: "font-medium text-destructive" },
    vencidas > 0 && { texto: vencidas === 1 ? "1 vencida" : `${vencidas} vencidas`, clase: "font-medium text-destructive" },
    enEspera > 0 && { texto: `${enEspera} en espera`, clase: "text-amber-700 dark:text-amber-400" },
  ].filter((senal) => senal !== false)

  return (
    <div className="flex flex-col gap-1">
      <button
        type="button"
        aria-expanded={abierta}
        aria-label={`${abierta ? "Ocultar" : "Ver"} las partes de #${padre.numero}: ${avance.hechas} de ${avance.total} hechas`}
        className="-mx-1.5 flex items-center gap-2 rounded-md px-1.5 py-1 text-left text-xs outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
        {...botonProps}
        onClick={() => setAbierta(!abierta)}
      >
        <ChevronDown className={cn("size-3.5 shrink-0 text-muted-foreground transition-transform", !abierta && "-rotate-90")} />
        <span className="h-1.5 w-14 shrink-0 overflow-hidden rounded-full bg-muted" aria-hidden>
          <span
            className={cn("block h-full rounded-full", completo ? "bg-emerald-500" : "bg-primary")}
            style={{ width: `${(avance.hechas / avance.total) * 100}%` }}
          />
        </span>
        <span className={cn("shrink-0 tabular-nums", completo ? "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground")}>
          {avance.hechas} de {avance.total}
        </span>
        <span className="min-w-0">
          {senales.map((senal, i) => (
            <span key={senal.texto} className={senal.clase}>
              {i > 0 && <span className="font-normal text-muted-foreground"> · </span>}
              {senal.texto}
            </span>
          ))}
        </span>
      </button>
      {abierta && (
        <ul className="m-0 flex list-none flex-col border-l pl-2">
          {ordenarPartes(partes).map((parte) => {
            const columna = COLUMNAS.find((c) => c.id === parte.estado)
            const esperas = loQueEspera(parte).length > 0
            const alerta = estaVencido(parte, hoy) || (parte.estado !== "hecho" && parte.urgente_en !== null) || parte.rebotado_en !== null
            return (
              <li key={parte.id}>
                <button
                  type="button"
                  className={cn(
                    "flex w-full min-w-0 items-center gap-2 rounded-md px-1.5 py-1 text-left text-xs outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring",
                    !esDelFiltro(parte) && "opacity-50"
                  )}
                  title={`#${parte.numero} · ${parte.texto} (${esperas ? "En espera" : columna?.name})`}
                  {...botonProps}
                  onClick={() => onAbrir(parte.id)}
                >
                  <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: columna?.color }} />
                  <span className={cn("min-w-0 flex-1 truncate", parte.estado === "hecho" && "text-muted-foreground line-through", alerta && "text-destructive")}>
                    <span className="text-muted-foreground tabular-nums">#{parte.numero}</span> {parte.texto}
                  </span>
                  {esperas && <span className="shrink-0 text-amber-700 dark:text-amber-400">En espera</span>}
                  <PerfilAvatar perfil={parte.perfil_id ? (perfilesPorId.get(parte.perfil_id) ?? null) : null} size="xs" />
                </button>
              </li>
            )
          })}
          {avance.total > partes.length && (
            <li className="px-1.5 py-1 text-xs text-muted-foreground">
              {avance.total - partes.length === 1 ? "1 parte más que no puedes ver" : `${avance.total - partes.length} partes más que no puedes ver`}
            </li>
          )}
        </ul>
      )}
    </div>
  )
}
