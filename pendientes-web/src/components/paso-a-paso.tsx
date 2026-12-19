import { useState } from "react"
import { ListOrdered } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import type { Pendiente } from "@/lib/api"
import { ordenarPartes, vanEnOrden, vanPasoAPaso } from "@/lib/partes"

// Hacer que cada parte espere a la anterior, en el orden en que están (o que ninguna espere a otra).
export function PasoAPaso({ partes, onOrdenar }: { partes: Pendiente[]; onOrdenar: (ids: string[], esperas: boolean) => void }) {
  const [abierto, setAbierto] = useState(false)
  if (partes.length < 2) return null
  const activo = vanPasoAPaso(partes)
  const elegir = (ids: string[]) => {
    onOrdenar(ids, true)
    setAbierto(false)
  }
  return (
    <Popover open={abierto} onOpenChange={setAbierto}>
      <PopoverTrigger asChild>
        <Button variant={activo ? "secondary" : "ghost"} size="xs" className={activo ? undefined : "text-muted-foreground"}>
          <ListOrdered /> Paso a paso
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="flex w-72 flex-col gap-3 text-sm">
        {activo ? (
          <>
            <p className="m-0">Cada parte espera a la anterior. Si las acomodas arrastrando, las esperas siguen el nuevo orden.</p>
            <Button size="sm" variant="outline" onClick={() => elegir([])}>
              Quitar las esperas
            </Button>
          </>
        ) : (
          <>
            <p className="m-0">
              Cada parte esperará a la anterior, en el orden en que están. Al terminar una, se le avisa a quien tiene la siguiente. No impide empezar
              antes.
            </p>
            {vanEnOrden(partes) && <p className="m-0 text-amber-700 dark:text-amber-400">Reemplaza las esperas que ya hay entre estas partes.</p>}
            <Button size="sm" onClick={() => elegir(ordenarPartes(partes).map((p) => p.id))}>
              Activar paso a paso
            </Button>
          </>
        )}
      </PopoverContent>
    </Popover>
  )
}
