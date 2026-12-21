import { useState, type ReactNode } from "react"
import { EyeOff, Flag, Sparkles } from "lucide-react"

import { PerfilAvatar } from "@/components/perfil-avatar"
import { Button } from "@/components/ui/button"
import type { Pendiente, Perfil } from "@/lib/api"
import { COLUMNAS, NADIE } from "@/lib/estados"
import { estaVencido, hoyEnElEquipo, loQueEspera, nombrarEsperas, ordenarPartes, paraHoy, senalesDe } from "@/lib/partes"
import { cn } from "@/lib/utils"

// Lo que se ve de «Qué hacer hoy».
const MAX_PARA_HOY = 6

export function EstadoParte({ parte }: { parte: Pendiente }) {
  const columna = COLUMNAS.find((c) => c.id === parte.estado)
  return (
    <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
      <span className="size-2 rounded-full" style={{ backgroundColor: columna?.color }} />
      {columna?.name}
    </span>
  )
}

function Enlace({ parte, onAbrir }: { parte: Pendiente; onAbrir: (id: string) => void }) {
  return (
    <button
      type="button"
      className="min-w-0 truncate text-left font-medium text-primary underline-offset-2 hover:underline"
      onClick={() => onAbrir(parte.id)}
      title={`Abrir #${parte.numero}`}
    >
      #{parte.numero} · {parte.texto}
    </button>
  )
}

type Pregunta = "traba" | "quien" | "hoy"
const PREGUNTAS: { id: Pregunta; boton: string; titulo: string }[] = [
  { id: "traba", boton: "Qué lo traba", titulo: "¿Qué lo está trabando?" },
  {
    id: "quien",
    boton: "Quién tiene qué",
    titulo: "¿Quién tiene partes abiertas?",
  },
  { id: "hoy", boton: "Qué hacer hoy", titulo: "¿Qué conviene hacer hoy?" },
]

// El asistente de un pendiente padre: qué lo traba, quién tiene qué y qué hacer hoy. Lo calcula el tablero con los datos de
// sus partes (sin IA); cada respuesta enlaza a la parte de donde sale. Solo lee: no cambia nada por su cuenta.
export function AsistentePartes({
  nombre = "Cómo va",
  padre,
  partes,
  perfilesPorId,
  ahora,
  onAbrir,
  onCerrarPadre,
  onOcultar,
  sinEncabezado = false,
  className,
}: {
  nombre?: string
  padre: Pendiente
  partes: Pendiente[]
  perfilesPorId: Map<string, Perfil>
  ahora: number
  onAbrir: (id: string) => void
  onCerrarPadre: () => void
  onOcultar?: () => void
  // Cuando ya lo nombra otra cosa (la pestaña en Funcionalidades).
  sinEncabezado?: boolean
  className?: string
}) {
  const [pregunta, setPregunta] = useState<Pregunta>("traba")
  const abiertas = partes.filter((p) => p.estado !== "hecho")
  const hoy = hoyEnElEquipo(ahora)
  const vencidas = partes.filter((p) => estaVencido(p, hoy)).length
  const enEspera = ordenarPartes(abiertas.filter((p) => loQueEspera(p).length > 0))
  const titulo = PREGUNTAS.find((p) => p.id === pregunta)?.titulo

  let respuesta: ReactNode
  if (partes.length > 0 && abiertas.length === 0 && padre.estado !== "hecho" && pregunta !== "quien") {
    respuesta = (
      <div className="flex flex-col items-start gap-2">
        <p className="m-0">Todas las partes están hechas: ya se puede cerrar #{padre.numero}.</p>
        <Button size="sm" onClick={onCerrarPadre}>
          <Flag /> Pasarlo a Hecho
        </Button>
      </div>
    )
  } else if (pregunta === "traba") {
    const conSenales = partes
      .map((parte) => ({
        parte,
        senales: senalesDe(parte, perfilesPorId, ahora),
      }))
      .filter(({ senales }) => senales.length > 0)
      .sort((a, b) => Number(Boolean(b.senales[0].grave)) - Number(Boolean(a.senales[0].grave)))
    respuesta =
      conSenales.length === 0 && enEspera.length === 0 ? (
        <p className="m-0">
          Nada trabado. {abiertas.length === 1 ? "Queda 1 parte abierta" : `Quedan ${abiertas.length} partes abiertas`}, todas con responsable y
          movimiento reciente.
        </p>
      ) : (
        <div className="flex flex-col gap-3">
          {(vencidas > 0 || enEspera.length > 0) && (
            <p className="m-0 font-semibold">
              {[vencidas > 0 && `${vencidas} ${vencidas === 1 ? "vencido" : "vencidos"}`, enEspera.length > 0 && `${enEspera.length} en espera`]
                .filter(Boolean)
                .join(" · ")}
            </p>
          )}
          {conSenales.length > 0 && (
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
              {conSenales.map(({ parte, senales }) => (
                <li key={parte.id} className="flex min-w-0 flex-col">
                  <Enlace parte={parte} onAbrir={onAbrir} />
                  <span className="text-xs text-muted-foreground">
                    {/* Sin responsable ya es una de sus señales. */}
                    {parte.perfil_id && `${perfilesPorId.get(parte.perfil_id)?.nombre ?? "Alguien"} · `}
                    {senales.map((senal, i) => (
                      <span key={senal.texto} className={cn(senal.grave && "font-medium text-destructive")}>
                        {i > 0 && " · "}
                        {senal.texto}
                      </span>
                    ))}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {enEspera.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold text-muted-foreground">Dependencias pendientes</span>
              <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                {enEspera.map((parte) => (
                  <li key={parte.id} className="flex min-w-0 flex-col">
                    <Enlace parte={parte} onAbrir={onAbrir} />
                    <span className="text-xs text-muted-foreground">espera a {nombrarEsperas(loQueEspera(parte))}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )
  } else if (pregunta === "quien") {
    const porPersona = new Map<string, Pendiente[]>()
    for (const parte of abiertas) porPersona.set(parte.perfil_id ?? NADIE, [...(porPersona.get(parte.perfil_id ?? NADIE) ?? []), parte])
    respuesta =
      abiertas.length === 0 ? (
        <p className="m-0">Nadie: no queda ninguna parte abierta.</p>
      ) : (
        <div className="flex flex-col gap-3">
          {[...porPersona].map(([perfilId, suyas]) => {
            const perfil = perfilesPorId.get(perfilId)
            return (
              <div key={perfilId} className="flex flex-col gap-1">
                <span className="flex items-center gap-1.5 text-xs font-semibold">
                  <PerfilAvatar perfil={perfil ?? null} size="xs" /> {perfil?.nombre ?? "Sin responsable"}
                  <span className="font-normal text-muted-foreground">· {suyas.length}</span>
                </span>
                {suyas.map((parte) => (
                  <span key={parte.id} className="flex min-w-0 items-center gap-2 pl-6">
                    <Enlace parte={parte} onAbrir={onAbrir} />
                    <EstadoParte parte={parte} />
                  </span>
                ))}
              </div>
            )
          })}
        </div>
      )
  } else {
    const lista = partes
      .map((parte) => ({ parte, tarea: paraHoy(parte, perfilesPorId, ahora) }))
      .filter((item): item is { parte: Pendiente; tarea: { orden: number; que: string } } => item.tarea !== null)
      .sort((a, b) => a.tarea.orden - b.tarea.orden || Date.parse(a.parte.actualizado_en) - Date.parse(b.parte.actualizado_en))
    respuesta =
      lista.length === 0 ? (
        <p className="m-0">Nada pendiente para hoy.</p>
      ) : (
        <ol className="m-0 flex list-decimal flex-col gap-2 pl-5 marker:text-muted-foreground">
          {lista.slice(0, MAX_PARA_HOY).map(({ parte, tarea }) => (
            <li key={parte.id}>
              <div className="flex min-w-0 flex-col">
                <Enlace parte={parte} onAbrir={onAbrir} />
                <span className="text-xs text-muted-foreground">
                  {perfilesPorId.get(parte.perfil_id ?? "")?.nombre ?? "Sin responsable"} · {tarea.que}
                </span>
              </div>
            </li>
          ))}
        </ol>
      )
  }

  return (
    <div className={cn("flex flex-col gap-3 rounded-lg border-t-2 border-t-primary bg-muted/40 p-3", className)}>
      <div className={cn("flex items-center gap-2", sinEncabezado && "hidden")}>
        <Sparkles className="size-4 text-primary" />
        <span className="text-sm font-semibold">{nombre}</span>
        {onOcultar && (
          <Button variant="ghost" size="xs" className="ml-auto text-muted-foreground" onClick={onOcultar} title="Ocultar este resumen">
            <EyeOff /> Ocultar
          </Button>
        )}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {PREGUNTAS.map((p) => (
          <Button key={p.id} size="xs" variant={pregunta === p.id ? "secondary" : "outline"} onClick={() => setPregunta(p.id)}>
            {p.boton}
          </Button>
        ))}
      </div>
      <p className="m-0 ml-auto max-w-[85%] rounded-xl rounded-br-sm bg-primary/10 px-3 py-1.5 text-sm text-primary">{titulo}</p>
      <div className="text-sm">{respuesta}</div>
    </div>
  )
}
