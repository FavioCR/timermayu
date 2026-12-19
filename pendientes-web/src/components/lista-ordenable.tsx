import type { ReactNode } from "react"
import { closestCenter, DndContext, KeyboardSensor, MouseSensor, TouchSensor, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core"
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable"
import { CSS } from "@dnd-kit/utilities"
import { GripVertical } from "lucide-react"

import { cn } from "@/lib/utils"

// Una lista que se acomoda arrastrando sus filas (con mouse, con el dedo tras un momento, o con el teclado desde el asa).
export function ListaOrdenable({
  ids,
  activa,
  onOrdenar,
  children,
}: {
  ids: string[]
  activa: boolean
  onOrdenar: (ids: string[]) => void
  children: ReactNode
}) {
  const sensores = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  )
  function alSoltar({ active, over }: DragEndEvent) {
    if (over && active.id !== over.id) onOrdenar(arrayMove(ids, ids.indexOf(String(active.id)), ids.indexOf(String(over.id))))
  }
  return (
    <DndContext sensors={sensores} collisionDetection={closestCenter} onDragEnd={alSoltar}>
      <SortableContext items={ids} strategy={verticalListSortingStrategy} disabled={!activa}>
        {children}
      </SortableContext>
    </DndContext>
  )
}

export function FilaOrdenable({
  id,
  nombre,
  activa,
  className,
  children,
}: {
  id: string
  // Cómo la nombra un lector de pantalla: «#12 Título».
  nombre: string
  activa: boolean
  className?: string
  children: ReactNode
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id })
  // El teclado solo toma la fila desde el asa: Enter en su botón tiene que abrirla.
  const { onKeyDown, ...puntero } = listeners ?? {}
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn("relative flex min-w-0 items-center gap-1", activa && "cursor-grab", isDragging && "z-10 cursor-grabbing rounded-md bg-card shadow-md ring-2 ring-primary", className)}
      {...(activa && puntero)}
    >
      {activa && (
        <button
          type="button"
          ref={setActivatorNodeRef}
          className="-ml-1 shrink-0 cursor-[inherit] rounded-sm py-1 text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
          {...attributes}
          aria-label={`Mover ${nombre}`}
          title="Arrastra para acomodar"
          onKeyDown={onKeyDown as React.KeyboardEventHandler}
        >
          <GripVertical className="size-4" />
        </button>
      )}
      {children}
    </li>
  )
}
