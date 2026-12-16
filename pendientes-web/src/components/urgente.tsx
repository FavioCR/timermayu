import { AlarmClock, Siren, X } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import type { CambiosPendiente, Pendiente } from "@/lib/api"
import { cn } from "@/lib/utils"

const horaCorta = new Intl.DateTimeFormat("es", { hour: "numeric", minute: "2-digit" })
const diaYHora = new Intl.DateTimeFormat("es", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })

// Un instante como lo pide <input type="datetime-local">, en la hora de este equipo: «2026-12-16T15:00».
function aLocal(iso: string) {
  const fecha = new Date(iso)
  const dos = (n: number) => String(n).padStart(2, "0")
  return `${fecha.getFullYear()}-${dos(fecha.getMonth() + 1)}-${dos(fecha.getDate())}T${dos(fecha.getHours())}:${dos(fecha.getMinutes())}`
}

const esHoy = (iso: string) => new Date(iso).toDateString() === new Date().toDateString()
// «15:00» si es hoy; si no, «mié 17 dic, 15:00».
const cuandoSuena = (iso: string) => (esHoy(iso) ? horaCorta.format(new Date(iso)) : diaYHora.format(new Date(iso)))

// Las filas del detalle: si es urgente y cuándo recordárselo a su responsable.
export function CamposUrgente({ pendiente, onCambiar }: { pendiente: Pendiente; onCambiar: (cambios: CambiosPendiente) => void }) {
  const pendienteDeSonar = pendiente.recordar_en && !pendiente.recordado_en
  return (
    <>
      <dt className="text-muted-foreground">Urgente</dt>
      <dd className="flex flex-wrap items-center gap-2">
        <Switch
          checked={pendiente.urgente_en !== null}
          onCheckedChange={(urgente) => onCambiar({ urgente })}
          aria-label="Urgente"
          className="data-[state=checked]:bg-destructive"
        />
        <span className={cn("text-xs", pendiente.urgente_en ? "font-medium text-destructive" : "text-muted-foreground")}>
          {pendiente.urgente_en
            ? pendiente.estado === "hecho"
              ? "Cumplido: ya no suena"
              : "Le suena y le notifica a su responsable cada hora (de 8:00 a 20:00) hasta que pase a Hecho"
            : "Si es urgente, le suena a su responsable cada hora hasta que pase a Hecho"}
        </span>
      </dd>

      <dt className="text-muted-foreground">Recordar</dt>
      <dd className="flex flex-wrap items-center gap-2">
        <Input
          type="datetime-local"
          aria-label="Cuándo recordárselo"
          // Cambia cuando cambia desde afuera (otra persona o un checklist).
          key={pendiente.recordar_en ?? "sin"}
          defaultValue={pendiente.recordar_en ? aLocal(pendiente.recordar_en) : ""}
          onBlur={(event) => {
            const valor = event.currentTarget.value
            const nuevo = valor ? new Date(valor).toISOString() : null
            if (nuevo !== pendiente.recordar_en) onCambiar({ recordar_en: nuevo })
          }}
          className="h-8 w-56"
        />
        {pendiente.recordar_en && (
          <>
            <span className="text-xs text-muted-foreground">{pendienteDeSonar ? "Le suena a su responsable a esa hora" : "Ya sonó"}</span>
            <Button variant="ghost" size="icon-xs" aria-label="Quitar el recordatorio" onClick={() => onCambiar({ recordar_en: null })}>
              <X />
            </Button>
          </>
        )}
      </dd>
    </>
  )
}

// En la tarjeta: urgente (en rojo) y la hora del recordatorio que todavía no sonó; en el de un checklist con hora, su hora
// aunque ya haya sonado.
export function MarcasDeTarjeta({ pendiente, horaDeChecklist = null }: { pendiente: Pendiente; horaDeChecklist?: string | null }) {
  const urgente = pendiente.urgente_en !== null && pendiente.estado !== "hecho"
  const recordatorio = pendiente.recordar_en && !pendiente.recordado_en ? pendiente.recordar_en : null
  if (!urgente && !recordatorio && !horaDeChecklist) return null
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {urgente && (
        <span
          className="inline-flex items-center gap-1 rounded-md bg-destructive px-1.5 py-0.5 text-[11px] leading-none font-semibold text-white [&_svg]:size-3"
          title="Urgente: le suena a su responsable cada hora hasta que pase a Hecho"
        >
          <Siren /> Urgente
        </span>
      )}
      {recordatorio ? (
        <span
          className="inline-flex items-center gap-1 rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[11px] leading-none font-medium text-amber-700 dark:text-amber-400 [&_svg]:size-3"
          title="Le suena a su responsable a esta hora"
        >
          <AlarmClock /> {cuandoSuena(recordatorio)}
        </span>
      ) : (
        horaDeChecklist && (
          <span
            className="inline-flex items-center gap-1 rounded-md bg-muted px-1.5 py-0.5 text-[11px] leading-none font-medium text-muted-foreground [&_svg]:size-3"
            title={pendiente.recordado_en ? `Sonó a las ${horaDeChecklist}` : `El checklist suena cada día a las ${horaDeChecklist}`}
          >
            <AlarmClock /> {horaDeChecklist}
          </span>
        )
      )}
    </div>
  )
}
