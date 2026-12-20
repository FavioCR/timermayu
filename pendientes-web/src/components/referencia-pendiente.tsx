import type { ReactNode } from "react"
import { HoverCard } from "radix-ui"
import { cn } from "cn"

import { PerfilAvatar } from "@/components/perfil-avatar"
import { haceCuanto } from "@/lib/actividad"
import type { Pendiente, Perfil } from "@/lib/api"
import type { Catalogo } from "@/lib/catalogo"
import { COLUMNAS } from "@/lib/estados"
import { tipoDe, useAreasDeTipos } from "@/lib/tipos"

// Lo que hace falta para mostrar «#277» en un mensaje como enlace a ese pendiente.
export type Referencias = {
  porNumero: Map<number, Pendiente>
  perfilesPorId: Map<string, Perfil>
  catalogo: Catalogo
  onAbrir: (id: string) => void
}

// «#277» en el texto de un mensaje (no «a#1», «#12a» ni «##3»).
export const NUMERO_DE_PENDIENTE = String.raw`(?<![\p{L}\p{N}_#&/])#(\d{1,7})(?![\p{L}\p{N}_])`

function Dato({ etiqueta, children }: { etiqueta: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-muted-foreground">{etiqueta}</dt>
      <dd className="m-0 flex min-w-0 items-center gap-1.5">{children}</dd>
    </>
  )
}

function Persona({ perfil }: { perfil: Perfil | undefined }) {
  return (
    <>
      <PerfilAvatar perfil={perfil} size="xs" />
      <span className="truncate">{perfil?.nombre ?? "Alguien que ya no está"}</span>
    </>
  )
}

function Personas({ ids, perfilesPorId }: { ids: string[]; perfilesPorId: Map<string, Perfil> }) {
  return <span className="truncate">{ids.map((id) => perfilesPorId.get(id)?.nombre ?? "Alguien").join(", ")}</span>
}

// El número de un pendiente dentro de un mensaje: al pasar por encima muestra de qué trata y en qué va; con un clic lo abre.
export function ReferenciaPendiente({
  pendiente,
  texto,
  mio,
  referencias: { perfilesPorId, catalogo, onAbrir },
}: {
  pendiente: Pendiente
  texto: string
  mio: boolean
  referencias: Referencias
}) {
  const columna = COLUMNAS.find((c) => c.id === pendiente.estado)
  const tipo = tipoDe(useAreasDeTipos(), pendiente.area_id, pendiente.tipo)
  const proyecto = catalogo.proyectos.find((p) => p.id === pendiente.proyecto_id)
  const organizacion = proyecto && catalogo.organizaciones.find((o) => o.id === proyecto.organizacion_id)
  const responsable = pendiente.perfil_id ? perfilesPorId.get(pendiente.perfil_id) : undefined
  const rebotado = pendiente.estado !== "hecho" && pendiente.rebotado_en
  return (
    <HoverCard.Root openDelay={250} closeDelay={100}>
      <HoverCard.Trigger asChild>
        <a
          href={`?p=${pendiente.id}`}
          onClick={(event) => {
            // Con Ctrl/Cmd se abre en otra pestaña, como cualquier enlace.
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return
            event.preventDefault()
            onAbrir(pendiente.id)
          }}
          className={cn(
            "rounded px-0.5 font-semibold whitespace-nowrap underline decoration-dotted underline-offset-2 hover:decoration-solid",
            mio ? "hover:bg-primary-foreground/20" : "text-primary hover:bg-primary/10"
          )}
        >
          {texto}
        </a>
      </HoverCard.Trigger>
      <HoverCard.Portal>
        <HoverCard.Content
          side="top"
          align="start"
          sideOffset={6}
          collisionPadding={8}
          className="z-50 flex w-80 max-w-[calc(100vw-1rem)] flex-col gap-2 rounded-lg border bg-popover p-3 text-xs text-popover-foreground shadow-md outline-none data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 data-[state=closed]:animate-out data-[state=closed]:fade-out-0"
        >
          <div className="flex items-center gap-1.5 text-muted-foreground">
            <span className="font-mono font-semibold text-foreground">#{pendiente.numero}</span>
            {tipo && (
              <span className="rounded px-1 font-mono text-[0.7rem] font-semibold text-white" style={{ backgroundColor: tipo.color }} title={tipo.descripcion ?? undefined}>
                {tipo.clave}
              </span>
            )}
            {columna && (
              <span className="ml-auto flex items-center gap-1">
                <span className="size-2 rounded-full" style={{ backgroundColor: columna.color }} />
                {columna.name}
              </span>
            )}
          </div>
          <p className="m-0 line-clamp-3 text-sm font-medium break-words">{pendiente.texto}</p>
          <dl className="m-0 grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-1">
            <Dato etiqueta="Proyecto">
              <span className="truncate">
                {proyecto ? (organizacion ? `${organizacion.nombre} · ${proyecto.nombre}` : proyecto.nombre) : "Sin organización"}
              </span>
            </Dato>
            <Dato etiqueta="Responsable">{pendiente.perfil_id ? <Persona perfil={responsable} /> : <span>Sin responsable</span>}</Dato>
            {pendiente.estado === "hecho" && pendiente.hecho_en && <Dato etiqueta="Hecho">{haceCuanto(pendiente.hecho_en)}</Dato>}
            {pendiente.aprobaciones.length > 0 && (
              <Dato etiqueta="Aprobado por">
                <Personas ids={pendiente.aprobaciones} perfilesPorId={perfilesPorId} />
              </Dato>
            )}
            {pendiente.revisiones.length > 0 && (
              <Dato etiqueta="Por revisar">
                <Personas ids={pendiente.revisiones.map((r) => r.revisor_id)} perfilesPorId={perfilesPorId} />
              </Dato>
            )}
            {rebotado && (
              <Dato etiqueta="Rebotado">
                <span className="truncate">
                  {pendiente.rebotado_por ? `por ${perfilesPorId.get(pendiente.rebotado_por)?.nombre ?? "alguien"} · ` : ""}
                  {haceCuanto(pendiente.rebotado_en!)}
                </span>
              </Dato>
            )}
          </dl>
          {rebotado && pendiente.rebote_nota && (
            <p className="m-0 line-clamp-2 border-l-2 border-amber-500/60 pl-2 break-words text-muted-foreground">{pendiente.rebote_nota}</p>
          )}
          {pendiente.num_observaciones > 0 && (
            <p className="m-0 text-amber-700 dark:text-amber-400">
              {pendiente.num_observaciones === 1 ? "1 observación abierta" : `${pendiente.num_observaciones} observaciones abiertas`}
            </p>
          )}
          <p className="m-0 text-muted-foreground">
            {pendiente.num_comentarios === 1 ? "1 mensaje" : `${pendiente.num_comentarios} mensajes`} · actualizado {haceCuanto(pendiente.actualizado_en)} · clic para abrir
          </p>
        </HoverCard.Content>
      </HoverCard.Portal>
    </HoverCard.Root>
  )
}
