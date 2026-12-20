import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react"
import { Folder, Plus, Sparkles, X } from "lucide-react"
import { cn } from "cn"

import { PerfilAvatar } from "@/components/perfil-avatar"
import { InsigniaTipo } from "@/components/tipo-select"
import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"
import type { Perfil, TipoDeArea, TipoTrabajo } from "@/lib/api"
import { sinTildes } from "@/lib/buscar"
import { involucrados, organizacionDe, sinProyectoDe, type Catalogo } from "@/lib/catalogo"

export type DatosNuevaTarjeta = {
  texto: string
  tipo: TipoTrabajo | null
  proyecto_id: string | null
  perfil_id: string | null
}

// Lo elegido, con su botón para quitarlo.
function Chip({ children, quitar, etiqueta }: { children: ReactNode; quitar?: () => void; etiqueta: string }) {
  return (
    <span className="flex items-center gap-1 rounded-md bg-muted py-0.5 pr-0.5 pl-1.5 text-xs">
      {children}
      {quitar ? (
        <button
          type="button"
          aria-label={etiqueta}
          className="rounded p-0.5 text-muted-foreground hover:bg-background hover:text-foreground"
          onMouseDown={(event) => event.preventDefault()}
          onClick={quitar}
        >
          <X className="size-3" />
        </button>
      ) : (
        <span className="w-1" />
      )}
    </span>
  )
}

const CON_IA = "pendientes:nueva-tarjeta-con-ia"
const leerConIa = () => {
  try {
    return localStorage.getItem(CON_IA) === "1"
  } catch {
    return false
  }
}

type Opcion = {
  clave: string
  grupo: "Tipo" | "Responsable" | "Proyecto"
  texto: string
  detalle?: string
  elegir: () => void
}

// Lo que se está escribiendo tras una «/» (al principio o después de un espacio), hasta el cursor.
function comandoEn(texto: string, cursor: number) {
  const hasta = texto.slice(0, cursor)
  const coincidencia = /(?:^|\s)\/([^\s/]*)$/.exec(hasta)
  return coincidencia
    ? {
        desde: hasta.length - coincidencia[1].length - 1,
        consulta: coincidencia[1],
      }
    : null
}

// "Agregar" dentro de Por hacer: abre una tarjeta en blanco que solo se crea al escribirle un título y dar Enter (o Crear).
// Con «/» se elige tipo, responsable o proyecto; empieza con los de la barra de arriba. Al crearse se cierra, y el tablero
// abre su detalle para completar lo que falte. Con la IA activada, lo escrito es un pedido: la IA pone el título, la
// descripción y lo que no se eligió (tipo, responsable, proyecto). Se recuerda si estaba activada.
export function NuevaTarjeta({
  inicial,
  perfiles,
  catalogo,
  tiposPara,
  onCrear,
}: {
  inicial: { proyecto_id: string | null; perfil_id: string | null }
  perfiles: Perfil[]
  catalogo: Catalogo
  // Los tipos del área en la que quedaría con ese responsable.
  tiposPara: (perfilId: string | null) => TipoDeArea[]
  // Devuelve true si se creó.
  onCrear: (datos: DatosNuevaTarjeta, opciones: { conIa: boolean }) => Promise<boolean>
}) {
  const idMenu = useId()
  const campo = useRef<HTMLInputElement>(null)
  const [abierta, setAbierta] = useState(false)
  const [texto, setTexto] = useState("")
  const [cursor, setCursor] = useState(0)
  const [tipo, setTipo] = useState<TipoTrabajo | null>(null)
  const [proyectoId, setProyectoId] = useState<string | null>(null)
  const [perfilId, setPerfilId] = useState<string | null>(null)
  const [elegida, setElegida] = useState(0)
  // Mientras se crea, cómo: solo o con la IA, que tarda más.
  const [creando, setCreando] = useState(false)
  const [conIa, setConIa] = useState(leerConIa)
  const idIa = useId()

  const personas = involucrados(perfiles, organizacionDe(catalogo, proyectoId))
  // Si el proyecto elegido no incluye al responsable, queda sin asignar (como en la barra de arriba).
  const responsable = personas.find((perfil) => perfil.id === perfilId) ?? null
  const tipos = tiposPara(responsable?.id ?? null)
  const tipoValido = tipo && tipos.some((t) => t.clave === tipo) ? tipo : null
  const proyecto = catalogo.proyectos.find((p) => p.id === proyectoId) ?? null
  const nombreDeProyecto = (id: string) => {
    const p = catalogo.proyectos.find((otro) => otro.id === id)
    const organizacion = organizacionDe(catalogo, id)
    return p ? (organizacion ? `${organizacion.nombre} › ${p.nombre}` : p.nombre) : ""
  }

  const comando = abierta ? comandoEn(texto, cursor) : null
  const usar = (elegir: () => void) => () => {
    if (!comando) return
    elegir()
    // Se quita la «/consulta» del título.
    const fin = comando.desde + 1 + comando.consulta.length
    const resto = (texto.slice(0, comando.desde) + texto.slice(fin)).replace(/\s{2,}/g, " ")
    setTexto(resto)
    setElegida(0)
    requestAnimationFrame(() => {
      const posicion = Math.min(comando.desde, resto.length)
      campo.current?.setSelectionRange(posicion, posicion)
      setCursor(posicion)
      campo.current?.focus()
    })
  }
  const opciones: Opcion[] = comando
    ? (
        [
          ...tipos.map((t) => ({
            clave: `tipo-${t.clave}`,
            grupo: "Tipo",
            texto: t.clave,
            detalle: t.descripcion ?? undefined,
            elegir: usar(() => setTipo(t.clave)),
          })),
          ...personas.map((p) => ({
            clave: `perfil-${p.id}`,
            grupo: "Responsable",
            texto: p.nombre,
            elegir: usar(() => setPerfilId(p.id)),
          })),
          ...catalogo.proyectos.map((p) => ({
            clave: `proyecto-${p.id}`,
            grupo: "Proyecto",
            texto: nombreDeProyecto(p.id),
            elegir: usar(() => setProyectoId(p.id)),
          })),
        ] as Opcion[]
      ).filter((opcion) => sinTildes(`${opcion.grupo} ${opcion.texto} ${opcion.detalle ?? ""}`).includes(sinTildes(comando.consulta)))
    : []
  const indice = Math.min(elegida, opciones.length - 1)
  const menuAbierto = opciones.length > 0

  function abrir() {
    setTexto("")
    setTipo(null)
    setProyectoId(inicial.proyecto_id)
    setPerfilId(inicial.perfil_id)
    setAbierta(true)
  }

  function cambiarConIa(valor: boolean) {
    setConIa(valor)
    try {
      localStorage.setItem(CON_IA, valor ? "1" : "0")
    } catch {
      // Sin almacenamiento, vuelve a como estaba al recargar.
    }
    campo.current?.focus()
  }

  async function crear() {
    const titulo = texto.trim()
    if (!titulo || creando) return
    setCreando(true)
    const listo = await onCrear({ texto: titulo, tipo: tipoValido, proyecto_id: proyectoId, perfil_id: responsable?.id ?? null }, { conIa })
    setCreando(false)
    if (listo) setAbierta(false)
  }

  function teclas(event: KeyboardEvent<HTMLInputElement>) {
    if (menuAbierto && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      event.preventDefault()
      const paso = event.key === "ArrowDown" ? 1 : -1
      setElegida((indice + paso + opciones.length) % opciones.length)
    } else if (menuAbierto && (event.key === "Enter" || event.key === "Tab")) {
      event.preventDefault()
      opciones[indice].elegir()
    } else if (event.key === "Enter") {
      event.preventDefault()
      crear()
    } else if (event.key === "Escape") {
      event.preventDefault()
      if (comando) {
        // Cierra solo el menú: se borra la «/» que lo abrió.
        setTexto(texto.slice(0, comando.desde) + texto.slice(comando.desde + 1 + comando.consulta.length))
      } else {
        setAbierta(false)
      }
    }
  }

  if (!abierta) {
    return (
      <div className="px-3 pt-2">
        <Button variant="ghost" size="sm" className="h-7 px-2 text-muted-foreground" onClick={abrir}>
          <Plus /> Agregar
        </Button>
      </div>
    )
  }

  return (
    <div className="relative mx-3 mt-2 rounded-lg border bg-card p-2.5 shadow-sm">
      <div className="flex items-center gap-2">
        <input
          ref={campo}
          autoFocus
          aria-label={conIa ? "Pedido para la IA" : "Título del nuevo pendiente"}
          role="combobox"
          aria-expanded={menuAbierto}
          aria-controls={menuAbierto ? idMenu : undefined}
          aria-activedescendant={menuAbierto ? `${idMenu}-${opciones[indice].clave}` : undefined}
          placeholder={conIa ? "Cuéntale a la IA qué hay que hacer…" : "Título del pendiente… («/» para tipo, responsable o proyecto)"}
          className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          maxLength={conIa ? 2000 : 500}
          value={texto}
          readOnly={creando}
          onChange={(event) => {
            setTexto(event.target.value)
            setCursor(event.target.selectionStart ?? event.target.value.length)
            setElegida(0)
          }}
          onSelect={(event) => setCursor(event.currentTarget.selectionStart ?? 0)}
          onKeyDown={teclas}
          // Sin título no hay nada que guardar: al salir, se cierra.
          onBlur={() => !texto.trim() && setAbierta(false)}
        />
        <label
          htmlFor={idIa}
          // Que tocar «IA» no saque el cursor del campo (vacío, la tarjeta se cerraría).
          onMouseDown={(event) => event.preventDefault()}
          className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground"
          title="Con la IA, escribe lo que hay que hacer y ella pone el título, la descripción y lo que falte"
        >
          <Sparkles className={cn("size-3.5", conIa && "text-primary")} /> IA
        </label>
        <Switch
          id={idIa}
          size="sm"
          checked={conIa}
          disabled={creando}
          onCheckedChange={cambiarConIa}
          onMouseDown={(event) => event.preventDefault()}
        />
      </div>
      {menuAbierto && (
        <ul
          id={idMenu}
          role="listbox"
          aria-label="Elegir tipo, responsable o proyecto"
          className="absolute top-full right-0 left-0 z-20 mt-1 max-h-64 overflow-y-auto rounded-lg border bg-popover p-1 text-sm shadow-md"
        >
          {opciones.map((opcion, posicion) => (
            <li key={opcion.clave}>
              {(posicion === 0 || opciones[posicion - 1].grupo !== opcion.grupo) && (
                <p className="px-2 pt-1.5 pb-1 text-xs font-medium text-muted-foreground">{opcion.grupo}</p>
              )}
              <div
                id={`${idMenu}-${opcion.clave}`}
                role="option"
                aria-selected={posicion === indice}
                className={cn("flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5", posicion === indice && "bg-accent")}
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => setElegida(posicion)}
                onClick={opcion.elegir}
              >
                <span className="truncate">{opcion.texto}</span>
                {opcion.detalle && <span className="ml-auto truncate text-xs text-muted-foreground">{opcion.detalle}</span>}
              </div>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {tipoValido && (
          <Chip etiqueta="Quitar el tipo" quitar={() => setTipo(null)}>
            <InsigniaTipo tipo={tipoValido} areaId={undefined} className="bg-transparent px-0" />
          </Chip>
        )}
        {responsable && (
          <Chip etiqueta="Quitar el responsable" quitar={() => setPerfilId(null)}>
            <PerfilAvatar perfil={responsable} size="sm" /> {responsable.nombre}
          </Chip>
        )}
        {proyecto && (
          // Al quitarlo queda en «Sin proyecto» de su organización.
          <Chip
            etiqueta="Quitar el proyecto"
            quitar={proyecto.sin_proyecto ? undefined : () => setProyectoId(sinProyectoDe(catalogo, proyecto.organizacion_id))}
          >
            <Folder className="size-3 text-muted-foreground" /> {nombreDeProyecto(proyecto.id)}
          </Chip>
        )}
        <span className="ml-auto flex gap-1">
          <Button size="xs" variant="ghost" onMouseDown={(event) => event.preventDefault()} onClick={() => setAbierta(false)}>
            Cancelar
          </Button>
          <Button size="xs" disabled={!texto.trim() || creando} onMouseDown={(event) => event.preventDefault()} onClick={crear}>
            {conIa && <Sparkles />}
            {creando ? (conIa ? "Pensando…" : "Creando…") : "Crear"}
          </Button>
        </span>
      </div>
    </div>
  )
}
