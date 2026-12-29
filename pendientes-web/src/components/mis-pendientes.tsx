import { useEffect, useMemo, useState } from "react"
import { Building2, ChevronRight, ListTodo, X } from "lucide-react"

import { InsigniaTipo } from "@/components/tipo-select"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet"
import type { Organizacion, Pendiente, Proyecto } from "@/lib/api"
import { grupos, misPendientes, type Grupo } from "@/lib/mis-pendientes"
import { hoyEnElEquipo } from "@/lib/partes"

const vacio: Record<Grupo, string> = {
  Todos: "Estás al día. No tienes tareas ni revisiones pendientes.",
  "Por hacer": "No tienes tareas por empezar.",
  Haciendo: "No tienes tareas en curso.",
  "Por revisar": "No tienes revisiones pendientes.",
}

export function MisPendientes({
  tarjetas,
  yo,
  proyectosPorId,
  organizacionesPorId,
  onAbrir,
  abierto,
  onAbiertoChange: setAbierto,
}: {
  tarjetas: (Pendiente & { column: string })[]
  yo: string
  proyectosPorId: Map<string, Proyecto>
  organizacionesPorId: Map<string, Organizacion>
  onAbrir: (id: string) => void
  // Lo lleva el tablero, para abrirlo o cerrarlo al seguir a alguien.
  abierto: boolean
  onAbiertoChange: (abierto: boolean) => void
}) {
  const [filtro, setFiltro] = useState<Grupo>("Todos")
  const [hoy, setHoy] = useState(() => hoyEnElEquipo())
  useEffect(() => {
    if (!abierto) return
    const actualizar = () => setHoy(hoyEnElEquipo())
    actualizar()
    const timer = window.setInterval(actualizar, 60_000)
    window.addEventListener("focus", actualizar)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener("focus", actualizar)
    }
  }, [abierto])
  const pendientes = useMemo(() => misPendientes(tarjetas, yo, hoy), [tarjetas, yo, hoy])
  const visibles = filtro === "Todos" ? pendientes : pendientes.filter((fila) => fila.grupo === filtro)

  return (
    <Sheet open={abierto} onOpenChange={setAbierto}>
      <SheetTrigger asChild>
        <Button
          variant="ghost"
          className="relative w-8 px-0 2xl:w-auto 2xl:px-2.5"
          aria-label={`Mis pendientes: ${pendientes.length}`}
          title="Mis pendientes"
          onClick={() => setFiltro("Todos")}
        >
          <ListTodo />
          <span className="hidden 2xl:inline">Mis pendientes</span>
          <span className="absolute -top-0.5 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-muted px-1 text-[10px] leading-none font-semibold text-muted-foreground tabular-nums ring-1 ring-border 2xl:static 2xl:h-5 2xl:min-w-5 2xl:text-xs 2xl:ring-0">
            {pendientes.length > 99 ? "99+" : pendientes.length}
          </span>
        </Button>
      </SheetTrigger>
      <SheetContent showCloseButton={false} data-seguir="seccion:mis-pendientes" className="gap-0 data-[side=right]:w-full data-[side=right]:sm:max-w-md">
        <SheetHeader className="border-b">
          <SheetTitle className="flex items-center gap-2 pr-10">
            <ListTodo className="size-4" /> Mis pendientes
          </SheetTitle>
          <SheetDescription className="pr-10 sm:pr-0">
            De todas tus organizaciones y proyectos. Primero lo urgente, lo vencido y lo que vence hoy.
          </SheetDescription>
          <div role="group" aria-label="Filtrar mis pendientes" className="mt-1 grid grid-cols-2 gap-1 min-[480px]:flex min-[480px]:flex-wrap">
            {grupos.map((grupo) => (
              <Button
                key={grupo}
                size="sm"
                className="h-auto min-h-11 whitespace-normal aria-pressed:font-semibold sm:min-h-7"
                variant={filtro === grupo ? "secondary" : "ghost"}
                aria-pressed={filtro === grupo}
                onClick={() => setFiltro(grupo)}
              >
                {grupo} {grupo === "Todos" ? pendientes.length : pendientes.filter((fila) => fila.grupo === grupo).length}
              </Button>
            ))}
          </div>
          <span role="status" className="sr-only">
            {filtro}, {visibles.length === 0 ? vacio[filtro] : visibles.length === 1 ? "1 resultado" : `${visibles.length} resultados`}
          </span>
        </SheetHeader>
        {/* Cada filtro empieza en su primera tarea, aunque se haya desplazado la lista anterior. */}
        <div key={filtro} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {visibles.length === 0 ? (
            <Empty className="m-4 w-auto border border-dashed">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <ListTodo />
                </EmptyMedia>
                <EmptyTitle>{filtro === "Todos" ? "Mis pendientes" : filtro}</EmptyTitle>
                <EmptyDescription>{vacio[filtro]}</EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <ul className="m-0 list-none p-0" aria-label="Mis pendientes">
              {visibles.map(({ pendiente, grupo, motivos, destacado }) => {
                const proyecto = pendiente.proyecto_id ? proyectosPorId.get(pendiente.proyecto_id) : undefined
                const organizacion = proyecto?.organizacion_id ? organizacionesPorId.get(proyecto.organizacion_id) : undefined
                return (
                  <li key={pendiente.id} className="border-b">
                    <button
                      type="button"
                      onClick={() => {
                        setAbierto(false)
                        onAbrir(pendiente.id)
                      }}
                      className="flex w-full items-center gap-3 px-4 py-3 text-left outline-none hover:bg-accent focus-visible:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                    >
                      <span className="min-w-0 flex-1">
                        {proyecto && (
                          <span className="mb-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                            <Building2 className="size-3 shrink-0" />
                            <span className="truncate">{organizacion ? `${organizacion.nombre} › ${proyecto.nombre}` : proyecto.nombre}</span>
                          </span>
                        )}
                        <span className="block text-sm font-medium wrap-anywhere">
                          {pendiente.tipo && <InsigniaTipo tipo={pendiente.tipo} areaId={pendiente.area_id} className="mr-1.5 align-[1px]" />}
                          #{pendiente.numero} {pendiente.texto}
                        </span>
                        <span className="mt-1 block text-xs text-muted-foreground">
                          <span className="font-medium text-foreground">{grupo}</span>
                          <span className={destacado ? "font-medium text-destructive" : undefined}>
                            {" · "}{motivos.join(" · ")}
                          </span>
                        </span>
                      </span>
                      <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
        <SheetClose asChild>
          <Button
            variant="ghost"
            size="icon-sm"
            className="absolute top-1 right-1 size-11 sm:top-3 sm:right-3 sm:size-7"
            aria-label="Cerrar Mis pendientes"
          >
            <X aria-hidden="true" />
          </Button>
        </SheetClose>
      </SheetContent>
    </Sheet>
  )
}
