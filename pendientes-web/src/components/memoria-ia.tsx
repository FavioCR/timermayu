import { useCallback, useEffect, useState } from "react"
import { Lock, Pencil, Plus, Trash2, Users } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { fechaCompleta, haceCuanto } from "@/lib/actividad"
import { api, mensajeDeError, type MemoriaDeIA, type NotaDeIA } from "@/lib/api"
import { useCambios } from "@/lib/cambios"

const MAX_NOTA = 400

function FormularioNota({ inicial = "", etiqueta, onGuardar, onCancelar }: {
  inicial?: string
  etiqueta: string
  onGuardar: (texto: string) => Promise<boolean>
  onCancelar: () => void
}) {
  const [texto, setTexto] = useState(inicial)
  const [guardando, setGuardando] = useState(false)

  async function guardar() {
    if (!texto.trim() || guardando) return
    setGuardando(true)
    if (!(await onGuardar(texto.trim()))) setGuardando(false)
  }

  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        void guardar()
      }}
    >
      <Textarea
        autoFocus
        aria-label={etiqueta}
        value={texto}
        maxLength={MAX_NOTA}
        placeholder="Prefiero respuestas cortas, con los pendientes en lista"
        onChange={(event) => setTexto(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault()
            void guardar()
          }
        }}
        className="min-h-16 text-sm"
      />
      <div className="flex justify-end gap-2">
        <Button type="button" size="sm" variant="ghost" onClick={onCancelar}>
          Cancelar
        </Button>
        <Button type="submit" size="sm" disabled={guardando || !texto.trim()}>
          {guardando ? "Guardando…" : "Guardar"}
        </Button>
      </div>
    </form>
  )
}

function Nota({ nota, credenciales, onCambio }: { nota: NotaDeIA; credenciales: string; onCambio: () => Promise<void> }) {
  const [editando, setEditando] = useState(false)
  const [borrando, setBorrando] = useState(false)

  if (editando) {
    return (
      <li className="rounded-lg border p-2.5">
        <FormularioNota
          inicial={nota.texto}
          etiqueta="Corregir la nota"
          onCancelar={() => setEditando(false)}
          onGuardar={async (texto) => {
            try {
              await api.memoriaDeIA.corregir(credenciales, nota.id, texto)
              await onCambio()
              setEditando(false)
              return true
            } catch (err) {
              toast.error(mensajeDeError(err))
              return false
            }
          }}
        />
      </li>
    )
  }

  async function borrar() {
    setBorrando(true)
    try {
      await api.memoriaDeIA.olvidar(credenciales, nota.id)
      await onCambio()
    } catch (err) {
      toast.error(mensajeDeError(err))
      setBorrando(false)
    }
  }

  return (
    <li className="flex items-start gap-2 rounded-lg border px-3 py-2">
      <div className="min-w-0 flex-1">
        <p className="m-0 text-sm break-words">{nota.texto}</p>
        <p className="m-0 mt-0.5 text-xs text-muted-foreground">
          {nota.conversacion && `${nota.conversacion} · `}
          <time dateTime={nota.actualizado_en} title={fechaCompleta.format(new Date(nota.actualizado_en))}>
            {haceCuanto(nota.actualizado_en)}
          </time>
        </p>
      </div>
      <div className="flex shrink-0">
        <Button type="button" size="icon-sm" variant="ghost" aria-label={`Corregir: ${nota.texto}`} title="Corregir" onClick={() => setEditando(true)}>
          <Pencil />
        </Button>
        <Button type="button" size="icon-sm" variant="ghost" aria-label={`Olvidar: ${nota.texto}`} title="Que la IA lo olvide" disabled={borrando} onClick={borrar}>
          <Trash2 />
        </Button>
      </div>
    </li>
  )
}

// Lo que la IA del buzón aprendió conversando: lo privado de quien mira (su chat con ella) y lo general (los grupos donde está).
export function MemoriaDeLaIA({ credenciales }: { credenciales: string }) {
  const [memoria, setMemoria] = useState<MemoriaDeIA | null>(null)
  const [error, setError] = useState("")
  const [agregando, setAgregando] = useState(false)

  const cargar = useCallback(
    () =>
      api.memoriaDeIA.leer(credenciales).then(
        (leida) => {
          setMemoria(leida)
          setError("")
        },
        (err) => setError(mensajeDeError(err))
      ),
    [credenciales]
  )

  useEffect(() => {
    void cargar()
  }, [cargar])

  useCambios((cambio) => cambio.tipo === "memoria" && cargar())

  if (error) {
    return (
      <p role="alert" className="text-sm text-destructive">
        {error}
      </p>
    )
  }
  if (!memoria) return <p className="m-0 text-sm text-muted-foreground">Cargando…</p>

  return (
    <div className="flex flex-col gap-5">
      <section className="flex flex-col gap-2" aria-labelledby="memoria-privada">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 id="memoria-privada" className="m-0 flex items-center gap-1.5 text-sm font-medium">
              <Lock className="size-3.5" /> Privada
            </h3>
            <p className="m-0 text-xs text-muted-foreground">De tu chat a solas con la IA. Solo la ves tú y no se usa en los grupos.</p>
          </div>
          {!agregando && (
            <Button type="button" size="sm" variant="outline" onClick={() => setAgregando(true)}>
              <Plus /> Agregar
            </Button>
          )}
        </div>
        {agregando && (
          <FormularioNota
            etiqueta="Nota nueva"
            onCancelar={() => setAgregando(false)}
            onGuardar={async (texto) => {
              try {
                await api.memoriaDeIA.anotar(credenciales, texto)
                await cargar()
                setAgregando(false)
                return true
              } catch (err) {
                toast.error(mensajeDeError(err))
                return false
              }
            }}
          />
        )}
        {memoria.privada.length > 0 ? (
          <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
            {memoria.privada.map((nota) => (
              <Nota key={nota.id} nota={nota} credenciales={credenciales} onCambio={cargar} />
            ))}
          </ul>
        ) : (
          !agregando && <p className="m-0 text-sm text-muted-foreground">Todavía nada. Cuéntale en el buzón cómo trabajas y lo irá anotando.</p>
        )}
      </section>

      <section className="flex flex-col gap-2" aria-labelledby="memoria-general">
        <div>
          <h3 id="memoria-general" className="m-0 flex items-center gap-1.5 text-sm font-medium">
            <Users className="size-3.5" /> General
          </h3>
          <p className="m-0 text-xs text-muted-foreground">De los grupos donde la llaman. Cada nota la ven quienes están en ese grupo.</p>
        </div>
        {memoria.general.length > 0 ? (
          <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
            {memoria.general.map((nota) => (
              <Nota key={nota.id} nota={nota} credenciales={credenciales} onCambio={cargar} />
            ))}
          </ul>
        ) : (
          <p className="m-0 text-sm text-muted-foreground">Todavía nada.</p>
        )}
      </section>
    </div>
  )
}
