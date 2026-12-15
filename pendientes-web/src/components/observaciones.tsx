import { useCallback, useEffect, useState } from "react"
import { ArrowUpRight, Check, ChevronDown, CopyPlus, LoaderCircle, MessageSquareWarning, RotateCcw, Sparkles, X } from "lucide-react"
import { toast } from "sonner"

import { DerivarDialog, type Derivado } from "@/components/derivar-dialog"
import { PerfilAvatar } from "@/components/perfil-avatar"
import { Button } from "@/components/ui/button"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import {
  api,
  esNoAutorizado,
  mensajeDeCodigo,
  mensajeDeError,
  type LecturaObservaciones,
  type Observacion,
  type Pendiente,
  type Perfil,
} from "@/lib/api"
import { haceCuanto, unirNombres } from "@/lib/actividad"
import { COLUMNAS } from "@/lib/estados"
import { sinFormato } from "@/lib/formato"

// Mientras la IA lee (o va a leer) el chat, se pregunta cada tanto cómo va: el aviso de que terminó puede no llegar.
const CONSULTAR_CADA_MS = 5000

type Estado = {
  observaciones: Observacion[]
  lectura: LecturaObservaciones
  error: string | null
  automaticas: boolean
}

// Las observaciones de un pendiente: lo que alguien pidió en su chat después de pasarlo a Hecho, que la IA lee y anota
// sola (o cuando se le pide). Las abiertas arriba, con lo necesario para atenderlas: crear el pendiente que las resuelve
// (enlazado a este), darlas por hechas o descartarlas. Debajo, plegadas, las ya atendidas: resueltas en el chat, con su
// pendiente o descartadas.
export function Observaciones({
  credenciales,
  pendiente,
  perfiles,
  perfilesPorId,
  yo,
  onCreado,
  onAbrirPendiente,
  onSalir,
}: {
  credenciales: string
  pendiente: Pendiente
  perfiles: Perfil[]
  perfilesPorId: Map<string, Perfil>
  yo: string | null
  // El pendiente que se creó con una observación, para ponerlo en el tablero.
  onCreado: (nuevo: Pendiente & { eligiendoTipo?: boolean }, original: Pendiente) => void
  onAbrirPendiente: (id: string) => void
  onSalir: () => void
}) {
  const [estado, setEstado] = useState<Estado | null>(null)
  const [aviso, setAviso] = useState("")
  const [creandoCon, setCreandoCon] = useState<Observacion | null>(null)
  const [ocupada, setOcupada] = useState<string | null>(null)
  const id = pendiente.id
  // Cambia cuando la IA anota algo, alguien decide sobre una o llega un mensaje: se vuelven a pedir.
  const version = `${pendiente.num_observaciones}:${pendiente.observaciones_en ?? ""}:${pendiente.num_comentarios}:${pendiente.estado}`

  const cargar = useCallback(
    () =>
      api.observaciones
        .listar(credenciales, id)
        .then((datos) => {
          setEstado(datos)
          setAviso("")
        })
        .catch((err) => (esNoAutorizado(err) ? onSalir() : setAviso(mensajeDeError(err)))),
    [credenciales, id, onSalir]
  )

  useEffect(() => {
    void cargar()
  }, [cargar, version])

  const lectura = estado?.lectura ?? null
  useEffect(() => {
    if (!lectura) return
    const temporizador = window.setInterval(() => void cargar(), CONSULTAR_CADA_MS)
    return () => window.clearInterval(temporizador)
  }, [lectura, cargar])

  async function leerAhora() {
    try {
      const nueva = await api.observaciones.leer(credenciales, id)
      setEstado((actual) => (actual ? { ...actual, lectura: nueva ?? "leyendo", error: null } : actual))
    } catch (err) {
      if (esNoAutorizado(err)) return onSalir()
      toast.error(mensajeDeError(err))
    }
  }

  async function decidir(observacion: Observacion, nuevo: "abierta" | "resuelta" | "descartada") {
    setOcupada(observacion.id)
    try {
      const cambiada = await api.observaciones.decidir(credenciales, observacion.id, nuevo)
      setEstado((actual) =>
        actual ? { ...actual, observaciones: actual.observaciones.map((o) => (o.id === cambiada.id ? cambiada : o)) } : actual
      )
    } catch (err) {
      if (esNoAutorizado(err)) return onSalir()
      toast.error(mensajeDeError(err))
    } finally {
      setOcupada(null)
    }
  }

  async function crear(datos: Derivado) {
    if (!creandoCon) return false
    try {
      const { pendiente: nuevo, observacion } = await api.observaciones.crearPendiente(credenciales, creandoCon.id, datos)
      setEstado((actual) =>
        actual ? { ...actual, observaciones: actual.observaciones.map((o) => (o.id === observacion.id ? observacion : o)) } : actual
      )
      setCreandoCon(null)
      onCreado(nuevo, pendiente)
      return true
    } catch (err) {
      if (esNoAutorizado(err)) onSalir()
      else toast.error(mensajeDeError(err))
      return false
    }
  }

  const observaciones = estado?.observaciones ?? []
  const abiertas = observaciones.filter((o) => o.estado === "abierta")
  const atendidas = observaciones.filter((o) => o.estado !== "abierta")
  const enHecho = pendiente.estado === "hecho"
  // Fuera de Hecho y sin ninguna anotada, no hay nada que mostrar.
  if (!enHecho && observaciones.length === 0) return null

  return (
    <section aria-label="Observaciones" className="-mx-4 flex flex-col gap-3 border-t px-4 pt-4">
      <header className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <h3 className="flex items-center gap-2 text-sm font-medium">
          <MessageSquareWarning className="size-4 text-muted-foreground" aria-hidden />
          Observaciones
          {abiertas.length > 0 && (
            <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-xs tabular-nums text-amber-700 dark:text-amber-400">
              {abiertas.length} {abiertas.length === 1 ? "abierta" : "abiertas"}
            </span>
          )}
        </h3>
        <span className="flex-1" />
        {lectura ? (
          <span className="flex items-center gap-1.5 text-xs text-muted-foreground" role="status">
            <LoaderCircle className="size-3.5 animate-spin" aria-hidden />
            {lectura === "leyendo" ? "La IA está leyendo el chat…" : "La IA leerá el chat en un momento"}
          </span>
        ) : (
          enHecho &&
          yo !== null && (
            <Button variant="ghost" size="sm" onClick={leerAhora} title="Que la IA lea el chat ahora y actualice las observaciones">
              <Sparkles /> Leer el chat
            </Button>
          )
        )}
      </header>

      {estado?.error && !lectura && (
        <p role="alert" className="text-xs text-destructive">
          La IA no pudo leer el chat: {mensajeDeCodigo(estado.error)}
        </p>
      )}
      {aviso && (
        <p role="alert" className="text-xs text-destructive">
          {aviso}
        </p>
      )}

      {estado && observaciones.length === 0 && !lectura && (
        <p className="text-sm text-muted-foreground">
          {estado.automaticas
            ? "Si alguien pide algo en el chat después de pasarlo a Hecho, la IA lo anota aquí para que no se pierda."
            : "Lo que se pida en el chat después de pasarlo a Hecho aparece aquí al tocar «Leer el chat»."}
        </p>
      )}

      {abiertas.length > 0 && (
        <ul className="flex flex-col gap-2">
          {abiertas.map((observacion) => (
            <li key={observacion.id} className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3">
              <p className="text-sm font-medium">{observacion.titulo}</p>
              {observacion.detalle && (
                <p className="mt-1 line-clamp-4 text-sm whitespace-pre-line text-muted-foreground">{observacion.detalle}</p>
              )}
              <Origen observacion={observacion} perfilesPorId={perfilesPorId} />
              {yo !== null && (
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button size="sm" disabled={ocupada === observacion.id} onClick={() => setCreandoCon(observacion)}>
                    <CopyPlus /> Crear pendiente
                  </Button>
                  <Button size="sm" variant="outline" disabled={ocupada === observacion.id} onClick={() => decidir(observacion, "resuelta")}>
                    <Check /> Ya está hecha
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-muted-foreground"
                    disabled={ocupada === observacion.id}
                    onClick={() => decidir(observacion, "descartada")}
                  >
                    <X /> Descartar
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {atendidas.length > 0 && (
        <Collapsible defaultOpen={abiertas.length === 0 && atendidas.length <= 3}>
          <CollapsibleTrigger className="group flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
            <ChevronDown className="size-3.5 transition-transform group-data-[state=closed]:-rotate-90" aria-hidden />
            {atendidas.length === 1 ? "1 atendida" : `${atendidas.length} atendidas`}
          </CollapsibleTrigger>
          <CollapsibleContent>
            <ul className="mt-2 flex flex-col gap-2">
              {atendidas.map((observacion) => (
                <Atendida
                  key={observacion.id}
                  observacion={observacion}
                  perfilesPorId={perfilesPorId}
                  puedeReabrir={yo !== null && ocupada !== observacion.id}
                  onReabrir={() => decidir(observacion, "abierta")}
                  onAbrirPendiente={onAbrirPendiente}
                />
              ))}
            </ul>
          </CollapsibleContent>
        </Collapsible>
      )}

      <DerivarDialog
        pendiente={creandoCon ? pendiente : null}
        personas={perfiles}
        inicial={
          creandoCon
            ? { texto: creandoCon.titulo, detalle: creandoCon.detalle ?? "", perfil_id: creandoCon.perfil_id ?? pendiente.perfil_id }
            : undefined
        }
        onCerrar={() => setCreandoCon(null)}
        onCrear={crear}
      />
    </section>
  )
}

// Quién la pidió y cuándo, y para quién sugiere la IA que sea.
function Origen({ observacion, perfilesPorId }: { observacion: Observacion; perfilesPorId: Map<string, Perfil> }) {
  const autores = [...new Set(observacion.origen.map((m) => m.autor))]
  const ultimo = observacion.origen.at(-1)
  const sugerido = observacion.perfil_id ? perfilesPorId.get(observacion.perfil_id) : undefined
  if (!ultimo && !sugerido) return null
  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
      {ultimo && (
        <span title={observacion.origen.map((m) => `${m.autor}: ${sinFormato(m.texto)}`).join("\n")}>
          Lo pidió {unirNombres(autores)} · {haceCuanto(ultimo.creado_en)}
          {observacion.origen.length > 1 && ` · ${observacion.origen.length} mensajes`}
        </span>
      )}
      {sugerido && (
        <span className="flex items-center gap-1">
          Para <PerfilAvatar perfil={sugerido} size="xs" /> {sugerido.nombre}
        </span>
      )}
    </div>
  )
}

function Atendida({
  observacion,
  perfilesPorId,
  puedeReabrir,
  onReabrir,
  onAbrirPendiente,
}: {
  observacion: Observacion
  perfilesPorId: Map<string, Perfil>
  puedeReabrir: boolean
  onReabrir: () => void
  onAbrirPendiente: (id: string) => void
}) {
  const quien = observacion.decidido_por ? perfilesPorId.get(observacion.decidido_por)?.nombre ?? "Alguien" : null
  const columna = COLUMNAS.find((c) => c.id === observacion.derivado_estado)
  const estado =
    observacion.estado === "derivada"
      ? null
      : observacion.estado === "resuelta"
        ? quien
          ? `${quien} la marcó como hecha`
          : `Resuelta en el chat${observacion.motivo ? `: ${observacion.motivo}` : ""}`
        : `${quien ?? "Alguien"} la descartó`
  return (
    <li className="flex items-start gap-2 text-sm">
      {observacion.estado === "descartada" ? (
        <X className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-label="Descartada" />
      ) : (
        <Check className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-label="Atendida" />
      )}
      <div className="min-w-0 flex-1">
        <p className={observacion.estado === "descartada" ? "text-muted-foreground line-through" : undefined}>{observacion.titulo}</p>
        {observacion.estado === "derivada" && observacion.derivado_id ? (
          <button
            type="button"
            className="flex items-center gap-1 text-xs text-primary hover:underline"
            onClick={() => onAbrirPendiente(observacion.derivado_id!)}
          >
            <ArrowUpRight className="size-3.5" aria-hidden />#{observacion.derivado_numero} {observacion.derivado_texto}
            {columna && <span className="text-muted-foreground">· {columna.name}</span>}
          </button>
        ) : (
          estado && <p className="text-xs text-muted-foreground">{estado}</p>
        )}
      </div>
      {observacion.estado !== "derivada" && puedeReabrir && (
        <Button variant="ghost" size="icon-sm" className="text-muted-foreground" title="Reabrir: todavía falta" onClick={onReabrir}>
          <RotateCcw />
        </Button>
      )}
    </li>
  )
}
