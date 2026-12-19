import { useCallback, useEffect, useState } from "react"
import { Bot, BrainCircuit, Pencil } from "lucide-react"
import { toast } from "sonner"

import { MemoriaDeLaIA } from "@/components/memoria-ia"
import { TextoConFormato } from "@/components/texto-con-formato"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { fechaCompleta, haceCuanto } from "@/lib/actividad"
import { api, ApiError, mensajeDeError, type Memoria } from "@/lib/api"
import { useCambios } from "@/lib/cambios"

const EJEMPLO = "## Quién sabe más de qué\n- Junior: frontend y diseño\n- Favio: pagos y dLocal\n\n## Cómo trabajamos\n- Los viernes no se despliega"

function UltimaEdicion({ memoria }: { memoria: Memoria }) {
  if (!memoria.editado_por || !memoria.actualizado_en) return null
  return (
    <p className="m-0 flex items-center gap-1 text-xs text-muted-foreground">
      Última edición: {memoria.editado_por}
      {memoria.via && (
        <span className="inline-flex items-center gap-0.5" title="Lo escribió un agente en su nombre">
          (<Bot className="size-3" /> vía {memoria.via})
        </span>
      )}
      {" · "}
      <time dateTime={memoria.actualizado_en} title={fechaCompleta.format(new Date(memoria.actualizado_en))}>
        {haceCuanto(memoria.actualizado_en)}
      </time>
    </p>
  )
}

// La memoria del equipo: un documento de notas que escriben personas e IAs (por el MCP) y que leen la IA del tablero y
// los agentes, por ejemplo para saber a quién asignar algo. Se guarda sobre la versión que se abrió: si otro la cambió
// mientras tanto, no se pisa sin preguntar.
export function MemoriaDialog({
  credenciales,
  abierto,
  onAbiertoChange,
}: {
  credenciales: string
  abierto: boolean
  onAbiertoChange: (abierto: boolean) => void
}) {
  const [memoria, setMemoria] = useState<Memoria | null>(null)
  const [error, setError] = useState("")
  // Lo que se está escribiendo y sobre qué versión; null: solo se lee.
  const [borrador, setBorrador] = useState<{ texto: string; version: number } | null>(null)
  const [guardando, setGuardando] = useState(false)
  // La que otro guardó mientras se escribía.
  const [conflicto, setConflicto] = useState<Memoria | null>(null)

  const cargar = useCallback(
    () =>
      api.memoria.leer(credenciales).then(
        (leida) => {
          setMemoria(leida)
          setError("")
        },
        (err) => setError(mensajeDeError(err))
      ),
    [credenciales]
  )

  useEffect(() => {
    if (abierto) void cargar()
  }, [abierto, cargar])

  const dejarDeEditar = () => {
    setBorrador(null)
    setConflicto(null)
  }

  // Si alguien (o una IA) la cambia, se ve enseguida; mientras se escribe, se recarga igual y al guardar se avisa.
  useCambios((cambio) => abierto && cambio.tipo === "memoria" && cargar())

  const editar = () => memoria && setBorrador({ texto: memoria.texto, version: memoria.version })

  async function guardar(texto: string, version: number) {
    setGuardando(true)
    try {
      const guardada = await api.memoria.guardar(credenciales, texto, version)
      setMemoria(guardada)
      dejarDeEditar()
      toast.success("Memoria guardada")
    } catch (err) {
      if (err instanceof ApiError && err.code === "memoria_cambio") {
        try {
          setConflicto(await api.memoria.leer(credenciales))
        } catch (otro) {
          toast.error(mensajeDeError(otro))
        }
      } else {
        toast.error(mensajeDeError(err))
      }
    } finally {
      setGuardando(false)
    }
  }

  return (
    <Dialog
      open={abierto}
      onOpenChange={(siguiente) => {
        if (!siguiente) dejarDeEditar()
        onAbiertoChange(siguiente)
      }}
    >
      <DialogContent className="flex max-h-[90vh] flex-col gap-4 sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <BrainCircuit className="size-5" /> Memoria
          </DialogTitle>
          <DialogDescription>
            Lo que la IA del tablero y los agentes tienen en cuenta: las notas que escribe el equipo y lo que la IA aprende en el buzón.
          </DialogDescription>
        </DialogHeader>

        <Tabs defaultValue="equipo" className="min-h-0 flex-1">
          <TabsList>
            <TabsTrigger value="equipo">Del equipo</TabsTrigger>
            <TabsTrigger value="ia">Lo que aprendió la IA</TabsTrigger>
          </TabsList>
          <TabsContent value="ia" className="min-h-0 overflow-y-auto pt-1">
            <MemoriaDeLaIA credenciales={credenciales} />
          </TabsContent>
          <TabsContent value="equipo" className="flex min-h-0 flex-col gap-4 data-[state=inactive]:hidden">
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}

            {borrador ? (
              <form
                className="flex min-h-0 flex-1 flex-col gap-3"
                onSubmit={(event) => {
                  event.preventDefault()
                  guardar(borrador.texto, borrador.version)
                }}
              >
                {conflicto && (
                  <div role="alert" className="flex flex-col gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
                    <p className="m-0">
                      <strong className="font-medium">{conflicto.editado_por ?? "Alguien"}</strong>
                      {conflicto.via ? ` (vía ${conflicto.via})` : ""} la cambió mientras escribías. Si guardas la tuya, se pierde lo que
                      escribió.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setMemoria(conflicto)
                          dejarDeEditar()
                        }}
                      >
                        Ver la suya y descartar lo mío
                      </Button>
                      <Button type="button" size="sm" variant="destructive" disabled={guardando} onClick={() => guardar(borrador.texto, conflicto.version)}>
                        Guardar la mía encima
                      </Button>
                    </div>
                  </div>
                )}
                <Textarea
                  autoFocus
                  aria-label="Memoria del equipo"
                  value={borrador.texto}
                  placeholder={EJEMPLO}
                  maxLength={20000}
                  onChange={(event) => setBorrador({ ...borrador, texto: event.target.value })}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                      event.preventDefault()
                      if (!guardando) guardar(borrador.texto, borrador.version)
                    }
                  }}
                  className="min-h-72 flex-1 resize-y font-mono text-sm"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="m-0 text-xs text-muted-foreground">
                    Markdown: <code># título</code>, <code>- lista</code>, <code>**negrita**</code>. ⌘/Ctrl + Enter guarda.
                  </p>
                  <div className="flex gap-2">
                    <Button type="button" variant="ghost" onClick={dejarDeEditar}>
                      Cancelar
                    </Button>
                    <Button type="submit" disabled={guardando || conflicto !== null}>
                      {guardando ? "Guardando…" : "Guardar"}
                    </Button>
                  </div>
                </div>
              </form>
            ) : (
              <>
                <div className="min-h-0 flex-1 overflow-y-auto rounded-lg border bg-muted/30 p-4 text-sm">
                  {memoria === null ? (
                    <p className="m-0 text-muted-foreground">Cargando…</p>
                  ) : memoria.texto.trim() ? (
                    <TextoConFormato texto={memoria.texto} hoja={(texto) => texto} mio={false} />
                  ) : (
                    <div className="flex flex-col gap-2 text-muted-foreground">
                      <p className="m-0">Todavía no hay nada. Por ejemplo:</p>
                      <TextoConFormato texto={EJEMPLO} hoja={(texto) => texto} mio={false} className="opacity-70" />
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {memoria ? <UltimaEdicion memoria={memoria} /> : <span />}
                  <Button onClick={editar} disabled={!memoria}>
                    <Pencil /> {memoria?.texto.trim() ? "Editar" : "Escribir"}
                  </Button>
                </div>
              </>
            )}
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  )
}
