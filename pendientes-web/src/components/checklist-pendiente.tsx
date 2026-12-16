import { useState } from "react"
import { AlarmClock, CalendarCheck, CalendarClock, CalendarX2, ListChecks, Plus, X } from "lucide-react"
import { toast } from "sonner"

import { PerfilAvatar } from "@/components/perfil-avatar"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { api, esNoAutorizado, mensajeDeError, type Casilla, type Checklist, type Pendiente, type Perfil } from "@/lib/api"
import { fechaCompleta, unirNombres } from "@/lib/actividad"
import { diaDeChecklist } from "@/lib/checklists"
import { cn } from "@/lib/utils"

const hora = new Intl.DateTimeFormat("es", { hour: "numeric", minute: "2-digit" })

// Las casillas de un pendiente (las de su checklist diario o las que se le agregaron): se marcan aquí, cualquiera que lo
// vea. Marcar la primera lo pasa a Haciendo y marcarlas todas, a Hecho (lo decide el servidor).
export function ChecklistPendiente({
  credenciales,
  pendiente,
  agregando,
  onAgregando,
  onActualizado,
  onSalir,
}: {
  credenciales: string
  pendiente: Pendiente
  // Si se está escribiendo la primera casilla de un pendiente que no tenía.
  agregando: boolean
  onAgregando: (agregando: boolean) => void
  onActualizado: (pendiente: Pendiente) => void
  onSalir: () => void
}) {
  const [nueva, setNueva] = useState("")
  const [guardando, setGuardando] = useState(false)
  // Lo que se acaba de marcar, mientras responde el servidor.
  const [marcando, setMarcando] = useState<Record<string, boolean>>({})
  const { casillas } = pendiente

  if (casillas.length === 0 && !agregando) return null

  const estaHecha = (casilla: Casilla) => marcando[casilla.id] ?? casilla.hecho_en !== null
  const hechas = casillas.filter(estaHecha).length
  const faltan = casillas.filter((casilla) => !estaHecha(casilla))

  function fallar(err: unknown) {
    if (esNoAutorizado(err)) onSalir()
    else toast.error(mensajeDeError(err))
  }

  async function marcar(casilla: Casilla, hecha: boolean) {
    setMarcando((antes) => ({ ...antes, [casilla.id]: hecha }))
    try {
      const actualizado = await api.casillas.actualizar(credenciales, casilla.id, { hecha })
      onActualizado(actualizado)
      if (hecha && actualizado.estado === "hecho" && pendiente.estado !== "hecho") toast.success("Checklist completo: pasó a Hecho")
    } catch (err) {
      fallar(err)
    } finally {
      setMarcando(({ [casilla.id]: _quitada, ...resto }) => resto)
    }
  }

  async function agregar() {
    const texto = nueva.trim()
    if (!texto || guardando) return
    setGuardando(true)
    try {
      onActualizado(await api.casillas.agregar(credenciales, pendiente.id, texto))
      setNueva("")
    } catch (err) {
      fallar(err)
    } finally {
      setGuardando(false)
    }
  }

  async function quitar(casilla: Casilla) {
    try {
      onActualizado(await api.casillas.borrar(credenciales, casilla.id))
    } catch (err) {
      fallar(err)
    }
  }

  return (
    <section aria-label="Checklist" className="flex flex-col gap-3 rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h3 className="m-0 text-sm font-semibold">Checklist</h3>
        {casillas.length > 0 && (
          <span
            className={cn("text-xs tabular-nums", hechas === casillas.length ? "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground")}
          >
            {hechas} de {casillas.length}
          </span>
        )}
        {pendiente.fecha && (
          <span className="flex items-center gap-1 text-xs text-muted-foreground [&_svg]:size-3.5">
            <CalendarCheck /> Checklist diario del {diaDeChecklist(pendiente.fecha)}
          </span>
        )}
      </div>
      {casillas.length > 0 && (
        <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
          <div
            className={cn("h-full rounded-full transition-all", hechas === casillas.length ? "bg-emerald-500" : "bg-primary")}
            style={{ width: `${(hechas / casillas.length) * 100}%` }}
          />
        </div>
      )}
      {pendiente.incumplido_en && (
        <p
          role="status"
          className="m-0 flex items-start gap-2 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive [&_svg]:mt-0.5 [&_svg]:size-4 [&_svg]:shrink-0"
        >
          <CalendarX2 />
          <span>
            Incumplido: terminó el día sin {faltan.length > 0 ? unirNombres(faltan.map((casilla) => `«${casilla.texto}»`)) : "todas las casillas"}.
            {faltan.length === 0 && " Ya se completó después."}
          </span>
        </p>
      )}
      <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
        {casillas.map((casilla) => {
          const hecha = estaHecha(casilla)
          return (
            <li key={casilla.id} className="group/casilla -mx-2 flex items-start gap-3 rounded-md px-2 py-1.5 hover:bg-muted/60">
              <Checkbox
                id={`casilla-${casilla.id}`}
                checked={hecha}
                disabled={casilla.id in marcando}
                onCheckedChange={(valor) => marcar(casilla, valor === true)}
                className="mt-0.5"
              />
              <label htmlFor={`casilla-${casilla.id}`} className="flex min-w-0 flex-1 cursor-pointer flex-col">
                <span className={cn("text-sm break-words", hecha && "text-muted-foreground line-through")}>{casilla.texto}</span>
                {hecha && casilla.hecho_en && (
                  <span className="text-xs text-muted-foreground" title={fechaCompleta.format(new Date(casilla.hecho_en))}>
                    {casilla.hecho_por ?? "Alguien"} · {hora.format(new Date(casilla.hecho_en))}
                  </span>
                )}
              </label>
              <Button
                variant="ghost"
                size="icon-xs"
                className="text-muted-foreground opacity-0 group-hover/casilla:opacity-100 focus-visible:opacity-100"
                aria-label={`Quitar «${casilla.texto}»`}
                onClick={() => quitar(casilla)}
              >
                <X />
              </Button>
            </li>
          )
        })}
      </ul>
      <form
        className="flex items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          agregar()
        }}
      >
        <Input
          value={nueva}
          onChange={(event) => setNueva(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape" && casillas.length === 0) {
              event.stopPropagation()
              onAgregando(false)
            }
          }}
          onBlur={() => casillas.length === 0 && !nueva.trim() && onAgregando(false)}
          autoFocus={agregando && casillas.length === 0}
          maxLength={300}
          placeholder="Agregar una casilla…"
          aria-label="Nueva casilla"
          className="h-8"
        />
        <Button type="submit" size="sm" variant="secondary" disabled={!nueva.trim() || guardando}>
          <Plus /> Agregar
        </Button>
      </form>
    </section>
  )
}

// En la tarjeta: cuántas casillas van marcadas y, si terminó su día sin completarlas, que quedó incumplido.
export function CasillasDeTarjeta({ casillas, incumplido }: { casillas: Casilla[]; incumplido: boolean }) {
  const hechas = casillas.filter((casilla) => casilla.hecho_en).length
  const completo = hechas === casillas.length
  return (
    <span
      className={cn(
        "flex shrink-0 items-center gap-1 text-xs tabular-nums [&_svg]:size-3.5",
        incumplido ? "font-medium text-destructive" : completo ? "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground"
      )}
      title={`${incumplido ? "Incumplido: terminó su día sin completarse. " : ""}${hechas} de ${casillas.length} casillas marcadas`}
    >
      {incumplido ? <CalendarX2 /> : <ListChecks />}
      {incumplido && "Incumplido "}
      {hechas}/{casillas.length}
    </span>
  )
}

// Al pie de Por hacer: los checklists que mañana crean su pendiente, apagados (todavía no existen). Se abren en Checklists.
export function ChecklistsDeManana({
  checklists,
  perfiles,
  dia,
  onAbrir,
}: {
  checklists: Checklist[]
  perfiles: Map<string, Perfil>
  dia: string
  onAbrir: () => void
}) {
  if (checklists.length === 0) return null
  return (
    <div className="flex flex-col gap-2 pt-1" aria-label="Checklists de mañana">
      <div className="flex items-center gap-2 text-[11px] font-medium tracking-wide text-muted-foreground/70 uppercase">
        <span className="h-px flex-1 bg-border" />
        <CalendarClock className="size-3.5" /> Mañana · {dia}
        <span className="h-px flex-1 bg-border" />
      </div>
      {checklists.map((lista) => {
        const responsable = lista.perfil_id ? (perfiles.get(lista.perfil_id) ?? null) : null
        return (
          <button
            key={lista.id}
            type="button"
            onClick={onAbrir}
            title="Se crea mañana. Ábrelo en Checklists para cambiarlo."
            className="flex flex-col gap-2 border border-dashed bg-card/40 p-3 text-left opacity-35 blur-[0.6px] grayscale transition hover:opacity-70 hover:blur-none focus-visible:opacity-70 focus-visible:blur-none"
          >
            <span className="text-sm font-medium break-words">{lista.titulo}</span>
            <span className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <PerfilAvatar perfil={responsable} size="sm" />
              {responsable?.nombre ?? "Sin asignar"}
              <span className="inline-flex items-center gap-1">
                <ListChecks className="size-3.5" /> 0/{lista.casillas.length}
              </span>
              {lista.hora && (
                <span className="inline-flex items-center gap-1">
                  <AlarmClock className="size-3.5" /> {lista.hora}
                </span>
              )}
            </span>
          </button>
        )
      })}
    </div>
  )
}
