import { useDroppable } from "@dnd-kit/core"
import { CornerDownRight } from "lucide-react"

import { idDeZona } from "@/lib/hacer-parte"
import { cn } from "@/lib/utils"

// Sobre una funcionalidad, mientras se arrastra un pendiente que puede ser parte de ella: soltarlo aquí lo hace parte. Va
// encima (no cambia el alto de la tarjeta, que dnd-kit ya midió) y, en el tablero, solo en la mitad de abajo: la de arriba
// sigue sirviendo para acomodar.
export function ZonaHacerParte({ padreId, visible, completa = false }: { padreId: string; visible: boolean; completa?: boolean }) {
  const { isOver, setNodeRef } = useDroppable({ id: idDeZona(padreId), disabled: !visible })
  if (!visible) return null
  return (
    <span
      ref={setNodeRef}
      data-hacer-parte={padreId}
      className={cn(
        "absolute inset-x-0 bottom-0 z-10 flex items-center justify-center gap-1.5 border-2 border-dashed px-2 text-xs font-medium transition-colors [&_svg]:size-4",
        completa ? "top-0 rounded-xl" : "top-1/2",
        isOver ? "border-primary bg-primary text-primary-foreground" : "border-primary/50 bg-card/95 text-primary"
      )}
    >
      <CornerDownRight /> {isOver ? "Suelta para hacerlo parte" : "Hacerlo parte"}
    </span>
  )
}
