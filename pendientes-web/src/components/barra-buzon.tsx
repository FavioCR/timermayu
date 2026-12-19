import { ChevronUp, Inbox, X } from "lucide-react"
import { useEffect, useRef } from "react"
import { cn } from "cn"

import { Buzon, IconoConversacion, VistaConversacion, type PropsBuzon } from "@/components/buzon"
import { llamaLaAtencion, nombreDeConversacion, otroDe, type BarraBuzon as EstadoBarra } from "@/lib/buzon"
import { useEquipo } from "@/lib/presencia"

type Props = Omit<PropsBuzon, "abierto" | "onAbiertoChange" | "elegida" | "onElegir"> & {
  barra: EstadoBarra
  sinLeer: number
  // Ver el buzón en la ventana grande: en esa conversación o en la lista.
  onVerEnGrande: (id: string | null) => void
}

function Contador({ valor, className }: { valor: number; className?: string }) {
  if (valor === 0) return null
  return (
    <span className={cn("flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-xs leading-none font-semibold text-primary-foreground tabular-nums", className)}>
      {valor > 9 ? "9+" : valor}
    </span>
  )
}

// El buzón abajo a la derecha, como el chat de Facebook: una barra que despliega la lista y, al lado, una ventanita por cada
// conversación abierta. Las minimizadas (y las que no caben) quedan como burbujas. En el celular es un botón que abre el
// buzón a pantalla completa.
export function BarraBuzon({ barra, sinLeer, onVerEnGrande, ...props }: Props) {
  const { conversaciones, yo, perfilesPorId, credenciales } = props
  const equipo = useEquipo(credenciales)
  const raiz = useRef<HTMLDivElement>(null)
  // Al abrir una (o volver a elegirla) se escribe ahí directo.
  const { foco } = barra
  useEffect(() => {
    if (foco) raiz.current?.querySelector<HTMLElement>(`[data-ventana-buzon="${foco.id}"] textarea`)?.focus()
  }, [foco])
  const porId = new Map(conversaciones.map((c) => [c.id, c]))
  const titulo = sinLeer ? `Buzón: ${sinLeer} ${sinLeer === 1 ? "conversación" : "conversaciones"} sin leer` : "Buzón"

  if (!barra.cabe) {
    return (
      <button
        type="button"
        onClick={() => onVerEnGrande(null)}
        aria-label={titulo}
        className="fixed right-4 bottom-4 z-40 flex size-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <Inbox className="size-6" />
        <Contador valor={sinLeer} className="absolute -top-1 -right-1 bg-destructive text-white ring-2 ring-background" />
      </button>
    )
  }

  const enLinea = (id: string) => {
    const otro = otroDe(porId.get(id)!, yo)
    return Boolean(otro && equipo.get(otro)?.en_linea)
  }
  const ventanas = barra.ventanas.filter((id) => porId.has(id))
  const burbujas = ventanas.filter((id) => !barra.visibles.includes(id))

  return (
    // De derecha a izquierda: la barra, las ventanas y las burbujas.
    // En modo oscuro el fondo es más claro que el del tablero, y los grises de adentro suben con él.
    <div
      ref={raiz}
      className="pointer-events-none fixed right-4 bottom-0 z-40 flex flex-row-reverse items-end gap-3 *:pointer-events-auto dark:[--accent:oklch(0.33_0.035_264)] dark:[--muted:oklch(0.34_0.03_264)] dark:[--secondary:oklch(0.34_0.03_264)]"
    >
      <section aria-label="Buzón" className={cn("flex flex-col overflow-hidden rounded-t-xl border border-b-0 border-primary bg-background shadow-xl shadow-primary/25 dark:bg-card dark:shadow-[0_0_28px] dark:shadow-primary/45", barra.lista ? "h-[min(36rem,calc(100svh-5rem))] w-80" : "w-60")}>
        {barra.lista ? (
          <Buzon
            {...props}
            elegida={null}
            onElegir={(id) => id && barra.abrir(id)}
            onAbiertoChange={() => barra.mostrarLista(false)}
            enBarra={{ onVerEnGrande: () => onVerEnGrande(null) }}
          />
        ) : (
          <button
            type="button"
            onClick={() => barra.mostrarLista(true)}
            aria-expanded={false}
            aria-label={titulo}
            className="flex h-12 items-center gap-2.5 bg-primary px-4 text-base font-semibold text-primary-foreground outline-none hover:brightness-110 focus-visible:ring-3 focus-visible:ring-primary-foreground/60 focus-visible:ring-inset"
          >
            <Inbox className="size-5" /> Buzón
            <Contador valor={sinLeer} className="bg-destructive text-white" />
            <ChevronUp className="ml-auto size-5" />
          </button>
        )}
      </section>

      {ventanas.map((id) => {
        const conversacion = porId.get(id)!
        const visible = barra.visibles.includes(id)
        return (
          // Minimizada sigue montada: al volver está como se dejó.
          <section
            key={id}
            data-ventana-buzon={id}
            aria-label={nombreDeConversacion(conversacion, yo, perfilesPorId)}
            tabIndex={-1}
            onFocus={() => barra.activar(id)}
            onBlur={() => barra.activar(null)}
            className={cn(
              "relative h-[min(30rem,calc(100svh-5rem))] w-84 flex-col overflow-hidden rounded-t-xl border border-b-0 border-primary/60 bg-background shadow-xl outline-none dark:bg-card",
              // Para ver y marcar las fotos antes de mandarlas hace falta más lugar.
              "has-data-vista-previa:h-[min(40rem,calc(100svh-5rem))] has-data-vista-previa:w-[min(36rem,calc(100vw-22rem))]",
              barra.activa === id && "border-primary shadow-primary/30 dark:shadow-[0_0_24px] dark:shadow-primary/35",
              visible ? "flex" : "hidden"
            )}
          >
            <VistaConversacion
              credenciales={credenciales}
              yo={yo}
              resumen={conversacion}
              personas={props.perfiles.filter((perfil) => perfil.tipo === "persona" && perfil.id !== yo)}
              perfilesPorId={perfilesPorId}
              enLinea={equipo}
              conIA={conversaciones.some((c) => c.automatico === "ia")}
              referencias={props.referencias}
              onVolver={() => barra.cerrar(id)}
              onCerrar={() => barra.cerrar(id)}
              onMarcarLeida={props.onMarcarLeida}
              onRecargar={props.onRecargar}
              onSalir={props.onSalir}
              enBarra={{
                activa: barra.activa === id,
                onMinimizar: () => barra.minimizar(id),
                onVerEnGrande: () => {
                  barra.cerrar(id)
                  onVerEnGrande(id)
                },
              }}
            />
          </section>
        )
      })}

      {burbujas.length > 0 && (
        <ul className="m-0 flex list-none flex-col gap-2 p-0 pb-3" aria-label="Conversaciones minimizadas">
          {burbujas.map((id) => {
            const conversacion = porId.get(id)!
            const nombre = nombreDeConversacion(conversacion, yo, perfilesPorId)
            return (
              <li key={id} className="group relative">
                <button
                  type="button"
                  onClick={() => barra.abrir(id)}
                  title={nombre}
                  aria-label={`Abrir ${nombre}${conversacion.sin_leer ? `: ${conversacion.sin_leer} sin leer` : ""}`}
                  className="flex size-12 items-center justify-center rounded-full border-2 border-primary bg-background shadow-lg outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                  <IconoConversacion conversacion={conversacion} yo={yo} perfilesPorId={perfilesPorId} enLinea={enLinea(id)} />
                </button>
                {llamaLaAtencion(conversacion) && <Contador valor={conversacion.sin_leer} className="pointer-events-none absolute -bottom-1 -left-1 bg-destructive text-white" />}
                <button
                  type="button"
                  onClick={() => barra.cerrar(id)}
                  aria-label={`Cerrar ${nombre}`}
                  className="absolute -top-1 -right-1 flex size-5 items-center justify-center rounded-full border bg-background text-muted-foreground opacity-0 shadow-sm group-hover:opacity-100 hover:text-foreground focus-visible:opacity-100 [@media(hover:none)]:opacity-100"
                >
                  <X className="size-3" />
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
