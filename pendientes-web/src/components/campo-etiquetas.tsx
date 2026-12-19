import { useId, useMemo, useRef, useState, type ComponentProps, type RefObject } from "react"
import { Sparkles } from "lucide-react"

import { PerfilAvatar } from "@/components/perfil-avatar"
import { Command, CommandGroup, CommandItem, CommandList } from "@/components/ui/command"
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover"
import { Textarea } from "@/components/ui/textarea"
import type { Pendiente, Perfil } from "@/lib/api"
import { sinTildes } from "@/lib/buscar"
import { COLUMNAS } from "@/lib/estados"

const MAX_SUGERENCIAS = 6
// Lo que se está escribiendo justo antes del cursor: «@fa», «#12» o «#matric».
const ETIQUETA_EN_CURSO = /(?:^|[\s(])([@#])([^\s@#]{0,30})$/u

// Sin perfil ni pendiente: la IA.
type Sugerencia = { id: string; texto: string; perfil: Perfil | null; pendiente: Pendiente | null }

// El campo de un mensaje del buzón: con @ se menciona a alguien de la conversación y con # se enlaza un pendiente, por su
// número o su título. Enter envía (o elige, si la lista está abierta); Shift+Enter hace un salto de línea.
export function CampoConEtiquetas({
  campo,
  value,
  onTexto,
  onEnviar,
  personas,
  pendientes,
  conIA = false,
  ...props
}: Omit<ComponentProps<"textarea">, "value" | "onChange" | "onSelect" | "onKeyDown" | "ref"> & {
  campo?: RefObject<HTMLTextAreaElement | null>
  value: string
  onTexto: (texto: string) => void
  onEnviar: () => void
  personas: Perfil[]
  pendientes: Map<number, Pendiente>
  // Se puede etiquetar a la IA del tablero (@IA), que contesta en la conversación.
  conIA?: boolean
}) {
  const propio = useRef<HTMLTextAreaElement>(null)
  const ref = campo ?? propio
  const idLista = useId()
  const [etiqueta, setEtiqueta] = useState<{ signo: string; consulta: string; inicio: number; fin: number } | null>(null)
  const [elegido, setElegido] = useState(0)

  const sugerencias = useMemo((): Sugerencia[] => {
    if (!etiqueta) return []
    const consulta = sinTildes(etiqueta.consulta)
    if (etiqueta.signo === "@") {
      const ia: Sugerencia[] = conIA && "ia".startsWith(consulta) ? [{ id: "ia", texto: "@IA", perfil: null, pendiente: null }] : []
      const quienes = personas
        .filter((perfil) => sinTildes(perfil.nombre).includes(consulta))
        .sort((a, b) => Number(sinTildes(b.nombre).startsWith(consulta)) - Number(sinTildes(a.nombre).startsWith(consulta)))
        .slice(0, MAX_SUGERENCIAS)
        .map((perfil): Sugerencia => ({ id: perfil.id, texto: `@${perfil.nombre}`, perfil, pendiente: null }))
      return [...ia, ...quienes]
    }
    // Con un número, el exacto primero; si no, los que no están hechos y los últimos que se movieron.
    const numero = /^\d+$/.test(consulta) ? consulta : null
    const peso = (p: Pendiente) => (String(p.numero) === numero ? 0 : p.estado !== "hecho" ? 1 : 2)
    return [...pendientes.values()]
      .filter((p) => (numero ? String(p.numero).startsWith(numero) : sinTildes(p.texto).includes(consulta)))
      .sort((a, b) => peso(a) - peso(b) || b.actualizado_en.localeCompare(a.actualizado_en))
      .slice(0, MAX_SUGERENCIAS)
      .map((pendiente) => ({ id: pendiente.id, texto: `#${pendiente.numero}`, perfil: null, pendiente }))
  }, [etiqueta, personas, pendientes, conIA])
  const sugerida = sugerencias[Math.min(elegido, sugerencias.length - 1)]

  function revisar(elemento: HTMLTextAreaElement) {
    const fin = elemento.selectionStart
    const encontrada = fin === elemento.selectionEnd ? ETIQUETA_EN_CURSO.exec(elemento.value.slice(0, fin)) : null
    if (!encontrada) return setEtiqueta(null)
    const [, signo, consulta] = encontrada
    if (signo !== etiqueta?.signo || consulta !== etiqueta.consulta) setElegido(0)
    setEtiqueta({ signo, consulta, inicio: fin - consulta.length - 1, fin })
  }

  function poner(texto: string) {
    if (!etiqueta) return
    const cursor = etiqueta.inicio + texto.length + 1
    onTexto(`${value.slice(0, etiqueta.inicio)}${texto} ${value.slice(etiqueta.fin)}`)
    setEtiqueta(null)
    requestAnimationFrame(() => {
      ref.current?.focus()
      ref.current?.setSelectionRange(cursor, cursor)
    })
  }

  return (
    <Popover open={sugerencias.length > 0} onOpenChange={(abierto) => !abierto && setEtiqueta(null)}>
      <PopoverAnchor asChild>
        <Textarea
          {...props}
          ref={ref}
          value={value}
          aria-autocomplete="list"
          aria-controls={sugerencias.length > 0 ? idLista : undefined}
          onChange={(event) => {
            onTexto(event.target.value)
            revisar(event.target)
          }}
          onSelect={(event) => revisar(event.currentTarget)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return
            const enter = event.key === "Enter" && !event.shiftKey
            if (sugerida && etiqueta) {
              if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault()
                setElegido((sugerencias.indexOf(sugerida) + (event.key === "ArrowDown" ? 1 : -1) + sugerencias.length) % sugerencias.length)
                return
              }
              // Si ya está escrito entero («#12», «@Favio»), Enter envía sin pedir elegirlo.
              const entero = sinTildes(sugerida.texto) === sinTildes(etiqueta.signo + etiqueta.consulta)
              if ((enter && !entero) || event.key === "Tab") {
                event.preventDefault()
                poner(sugerida.texto)
                return
              }
            }
            if (enter) {
              event.preventDefault()
              setEtiqueta(null)
              onEnviar()
            }
          }}
        />
      </PopoverAnchor>
      {/* El foco se queda en el mensaje mientras se elige; Escape cierra solo la lista. */}
      <PopoverContent
        side="top"
        align="start"
        className="w-80 max-w-[calc(100vw-2rem)] p-0"
        onOpenAutoFocus={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => event.preventDefault()}
        onInteractOutside={(event) => {
          if (ref.current?.contains(event.target as Node)) event.preventDefault()
        }}
      >
        <Command shouldFilter={false} value={sugerida?.id ?? ""} onValueChange={(id) => setElegido(Math.max(sugerencias.findIndex((s) => s.id === id), 0))}>
          <CommandList id={idLista}>
            <CommandGroup heading={etiqueta?.signo === "#" ? "Enlazar un pendiente" : "Mencionar"}>
              {sugerencias.map(({ id, texto, perfil, pendiente }) => (
                <CommandItem key={id} value={id} onSelect={() => poner(texto)}>
                  {perfil ? (
                    <>
                      <PerfilAvatar perfil={perfil} size="sm" /> {perfil.nombre}
                    </>
                  ) : !pendiente ? (
                    <>
                      <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
                        <Sparkles className="size-3.5 text-current" />
                      </span>
                      IA <span className="ml-auto text-xs text-muted-foreground">te contesta aquí</span>
                    </>
                  ) : (
                    <>
                      <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: COLUMNAS.find((c) => c.id === pendiente.estado)?.color }} />
                      <span className="shrink-0 text-muted-foreground tabular-nums">{texto}</span>
                      <span className="truncate">{pendiente.texto}</span>
                    </>
                  )}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
