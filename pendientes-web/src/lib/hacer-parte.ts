import { closestCenter, pointerWithin, type CollisionDetection } from "@dnd-kit/core"

import type { Pendiente } from "@/lib/api"

const ZONA = "hacer-parte:"
export const idDeZona = (padreId: string) => `${ZONA}${padreId}`
// El padre de la zona donde se soltó; null si no es una zona.
export const padreDeZona = (id: unknown) => (typeof id === "string" && id.startsWith(ZONA) ? id.slice(ZONA.length) : null)

// Las partes son de un solo nivel: lo que tiene partes no puede ser parte, y lo que crea un checklist diario tampoco.
export const puedeSerParte = (p: Pendiente, tienePartes: boolean) => !tienePartes && p.partes_total === 0 && !p.fecha

const dentro = ({ x, y }: { x: number; y: number }, r: DOMRect) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom

// En el tablero: si el puntero está en una zona, esa; si no, la tarjeta o columna más cercana, como siempre. La zona se
// busca donde se ve en ese momento, porque las tarjetas se corren al arrastrar. Al entrar a una las tarjetas vuelven a su
// lugar, así que se sigue en ella mientras el puntero no salga de donde estaba: si no, parpadearía.
export function colisionConZonas(): CollisionDetection {
  let actual: { id: string; rect: DOMRect } | null = null
  return (args) => {
    const punto = args.pointerCoordinates
    if (punto) {
      const zona = document.elementsFromPoint(punto.x, punto.y).find((e): e is HTMLElement => e instanceof HTMLElement && Boolean(e.dataset.hacerParte))
      if (zona) {
        const id = idDeZona(zona.dataset.hacerParte!)
        if (actual?.id !== id) actual = { id, rect: zona.getBoundingClientRect() }
        return [{ id }]
      }
      if (actual && dentro(punto, actual.rect) && args.droppableContainers.some((c) => c.id === actual?.id && !c.disabled)) return [{ id: actual.id }]
    }
    actual = null
    return closestCenter({ ...args, droppableContainers: args.droppableContainers.filter((c) => padreDeZona(c.id) === null) })
  }
}

// En la lista de funcionalidades solo hay zonas.
export const soloZonas: CollisionDetection = (args) => pointerWithin(args)
