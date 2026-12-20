import { useCallback, useEffect, useState, type FormEvent } from "react"
import { CalendarClock, ListChecks, Pencil, Plus, Trash2 } from "lucide-react"

import { PerfilAvatar } from "@/components/perfil-avatar"
import { ProyectoCombobox } from "@/components/proyecto-combobox"
import { RevisoresSelector } from "@/components/revisores-selector"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { api, esNoAutorizado, mensajeDeError, type Area, type Checklist, type Perfil, type Proyecto } from "@/lib/api"
import { organizacionPrincipal, sinProyectoDe, type Catalogo } from "@/lib/catalogo"
import { useCambios } from "@/lib/cambios"
import { DIAS_SEMANA, describirDias, diaCortoDeChecklist, diaDeChecklist } from "@/lib/checklists"
import { cn } from "@/lib/utils"

const NADIE = "nadie"
const SU_AREA = "su-area"
const TODOS_LOS_DIAS = [1, 2, 3, 4, 5, 6, 7]

type Borrador = {
  titulo: string
  // Una casilla por línea.
  casillas: string
  perfil_id: string | null
  area_id: string | null
  proyecto_id: string | null
  revisores: string[]
  dias: number[]
  // HH:MM o null (no suena).
  hora: string | null
  activo: boolean
}

const VACIO: Borrador = {
  titulo: "",
  casillas: "",
  perfil_id: null,
  area_id: null,
  proyecto_id: null,
  revisores: [],
  dias: TODOS_LOS_DIAS,
  hora: null,
  activo: true,
}

const aBorrador = (lista: Checklist): Borrador => ({ ...lista, casillas: lista.casillas.join("\n") })

type Props = {
  credenciales: string
  abierto: boolean
  onAbiertoChange: (abierto: boolean) => void
  perfiles: Perfil[]
  areas: Area[]
  catalogo: Catalogo
  onCrearProyecto: (datos: { nombre: string; organizacion_id: string | null }) => Promise<Proyecto | null>
  // Abre el pendiente de uno de sus días.
  onAbrirPendiente: (id: string) => void
  onSalir: () => void
}

// Los checklists diarios: rutinas (abrir la tienda, revisar las redes…) que cada día que les toca crean un pendiente con
// sus casillas para su responsable. Si el día termina con casillas sin marcar, queda incumplido y se le avisa a quien lo
// programó. Cualquiera los crea y los cambia; se ve cómo le fue a cada uno en sus últimos días.
export function ChecklistsDialog({ abierto, onAbiertoChange, ...props }: Props) {
  return (
    <Dialog open={abierto} onOpenChange={onAbiertoChange}>
      <DialogContent className="flex max-h-[min(48rem,92svh)] flex-col sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ListChecks className="size-5 text-primary" /> Checklists diarios
          </DialogTitle>
          <DialogDescription>
            Cada día que le toca, se crea un pendiente con sus casillas para su responsable (con la etiqueta «schedule»). Si el día termina con
            casillas sin marcar, queda incumplido y te avisa.
          </DialogDescription>
        </DialogHeader>
        {abierto && <Contenido {...props} onCerrar={() => onAbiertoChange(false)} />}
      </DialogContent>
    </Dialog>
  )
}

function Contenido({
  credenciales,
  perfiles,
  areas,
  catalogo,
  onCrearProyecto,
  onAbrirPendiente,
  onSalir,
  onCerrar,
}: Omit<Props, "abierto" | "onAbiertoChange"> & { onCerrar: () => void }) {
  const [checklists, setChecklists] = useState<Checklist[] | null>(null)
  // El que se está editando: "nuevo" o el id de uno; null, la lista.
  const [editando, setEditando] = useState<string | null>(null)
  const [borrador, setBorrador] = useState<Borrador>(VACIO)
  const [confirmando, setConfirmando] = useState(false)
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState("")
  const personas = perfiles.filter((perfil) => perfil.tipo === "persona")
  const perfilesPorId = new Map(perfiles.map((perfil) => [perfil.id, perfil]))

  const fallar = useCallback(
    (err: unknown) => {
      if (esNoAutorizado(err)) onSalir()
      else setError(mensajeDeError(err))
    },
    [onSalir]
  )

  const cargar = useCallback(() => {
    api.checklists.listar(credenciales).then(setChecklists, fallar)
  }, [credenciales, fallar])
  useEffect(cargar, [cargar])
  // Lo que cambie otra persona (o un día nuevo, que crea pendientes) se ve aquí.
  useCambios(
    useCallback(
      (cambio) => {
        if (cambio.tipo === "checklists" || cambio.tipo === "pendientes" || cambio.tipo === "conectado") cargar()
      },
      [cargar]
    )
  )

  function editar(lista: Checklist | null) {
    setEditando(lista?.id ?? "nuevo")
    setBorrador(lista ? aBorrador(lista) : { ...VACIO, proyecto_id: sinProyectoDe(catalogo, organizacionPrincipal(catalogo)?.id) })
    setConfirmando(false)
    setError("")
  }

  const poner = (cambios: Partial<Borrador>) => setBorrador((antes) => ({ ...antes, ...cambios }))
  // Las áreas que se ofrecen son las de su responsable (todas, si no tiene responsable o no está en ninguna).
  const areasDe = (perfilId: string | null) => {
    const suyas = perfilId ? areas.filter((area) => area.miembros.includes(perfilId)) : []
    return suyas.length > 0 ? suyas : areas
  }
  const areasDelResponsable = areasDe(borrador.perfil_id)
  // Al cambiar de responsable, un área que no es suya vuelve a «La del responsable».
  function elegirResponsable(perfilId: string | null) {
    setBorrador((antes) => ({
      ...antes,
      perfil_id: perfilId,
      area_id: antes.area_id && areasDe(perfilId).some((area) => area.id === antes.area_id) ? antes.area_id : null,
    }))
  }
  const casillas = borrador.casillas
    .split("\n")
    .map((linea) => linea.replace(/^\s*(?:[-*•]|\[[ x]?\]|\d+[.)])\s*/i, "").trim())
    .filter(Boolean)

  async function guardar(event: FormEvent) {
    event.preventDefault()
    if (guardando) return
    const datos = { ...borrador, titulo: borrador.titulo.trim(), casillas }
    setGuardando(true)
    try {
      const guardado =
        editando === "nuevo" ? await api.checklists.crear(credenciales, datos) : await api.checklists.actualizar(credenciales, editando!, datos)
      setChecklists((actuales) => [...(actuales ?? []).filter((lista) => lista.id !== guardado.id), guardado].sort(porTitulo))
      setEditando(null)
      setError("")
    } catch (err) {
      fallar(err)
    } finally {
      setGuardando(false)
    }
  }

  async function cambiarActivo(lista: Checklist, activo: boolean) {
    setChecklists((actuales) => actuales?.map((otra) => (otra.id === lista.id ? { ...otra, activo } : otra)) ?? null)
    try {
      const guardado = await api.checklists.actualizar(credenciales, lista.id, { activo })
      setChecklists((actuales) => actuales?.map((otra) => (otra.id === lista.id ? guardado : otra)) ?? null)
    } catch (err) {
      fallar(err)
      cargar()
    }
  }

  async function borrar() {
    if (!editando || editando === "nuevo") return
    try {
      await api.checklists.borrar(credenciales, editando)
      setChecklists((actuales) => actuales?.filter((lista) => lista.id !== editando) ?? null)
      setEditando(null)
    } catch (err) {
      fallar(err)
    }
  }

  if (editando) {
    const listo = borrador.titulo.trim() && casillas.length > 0 && borrador.dias.length > 0
    return (
      <form onSubmit={guardar} className="-mx-1 flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-1 pb-1">
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="font-medium">Título</span>
          <Input
            value={borrador.titulo}
            onChange={(event) => poner({ titulo: event.target.value })}
            placeholder="Apertura de tienda"
            maxLength={480}
            autoFocus
          />
        </label>
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="font-medium">
            Casillas <span className="font-normal text-muted-foreground">· una acción por línea</span>
          </span>
          <Textarea
            value={borrador.casillas}
            onChange={(event) => poner({ casillas: event.target.value })}
            placeholder={"Abrir caja\nLimpiar vitrinas\nRevisar stock"}
            rows={6}
          />
          {casillas.length > 0 && (
            <span className="text-xs text-muted-foreground">{casillas.length === 1 ? "1 casilla" : `${casillas.length} casillas`}</span>
          )}
        </label>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5 text-sm">
            <span className="font-medium">Responsable</span>
            <Select value={borrador.perfil_id ?? NADIE} onValueChange={(valor) => elegirResponsable(valor === NADIE ? null : valor)}>
              <SelectTrigger aria-label="Responsable" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NADIE}>Sin asignar</SelectItem>
                {personas.map((perfil) => (
                  <SelectItem key={perfil.id} value={perfil.id}>
                    <PerfilAvatar perfil={perfil} size="sm" /> {perfil.nombre}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {areasDelResponsable.length > 0 && (
            <div className="flex flex-col gap-1.5 text-sm">
              <span className="font-medium">Área</span>
              <Select value={borrador.area_id ?? SU_AREA} onValueChange={(valor) => poner({ area_id: valor === SU_AREA ? null : valor })}>
                <SelectTrigger aria-label="Área" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={SU_AREA}>La del responsable</SelectItem>
                  {areasDelResponsable.map((area) => (
                    <SelectItem key={area.id} value={area.id}>
                      <span className="size-2 rounded-full" style={{ backgroundColor: area.color }} /> {area.nombre}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          <div className="flex flex-col gap-1.5 text-sm">
            <span className="font-medium">Proyecto</span>
            <ProyectoCombobox
              etiqueta="Proyecto del checklist"
              valor={borrador.proyecto_id}
              onCambiar={(proyectoId) => poner({ proyecto_id: proyectoId })}
              catalogo={catalogo}
              onCrear={onCrearProyecto}
              className="w-full"
            />
          </div>
          <div className="flex flex-col gap-1.5 text-sm">
            <span className="font-medium">Revisores</span>
            <RevisoresSelector
              etiqueta="Revisores del checklist"
              personas={personas}
              seleccionados={borrador.revisores}
              onCambiar={(ids) => poner({ revisores: ids })}
              className="w-full"
            />
          </div>
        </div>

        <fieldset className="flex flex-col gap-2 text-sm">
          <legend className="mb-1.5 font-medium">
            Días <span className="font-normal text-muted-foreground">· {borrador.dias.length ? describirDias(borrador.dias) : "ninguno"}</span>
          </legend>
          <div className="flex flex-wrap items-center gap-1.5">
            {DIAS_SEMANA.map(({ dia, corto, nombre }) => {
              const elegido = borrador.dias.includes(dia)
              return (
                <Button
                  key={dia}
                  type="button"
                  size="icon-sm"
                  variant={elegido ? "default" : "outline"}
                  aria-pressed={elegido}
                  aria-label={nombre}
                  title={nombre}
                  onClick={() => poner({ dias: elegido ? borrador.dias.filter((otro) => otro !== dia) : [...borrador.dias, dia].sort() })}
                >
                  {corto}
                </Button>
              )
            })}
            <Button type="button" size="sm" variant="ghost" onClick={() => poner({ dias: TODOS_LOS_DIAS })}>
              Todos
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => poner({ dias: [1, 2, 3, 4, 5] })}>
              Lunes a viernes
            </Button>
          </div>
        </fieldset>

        <div className="flex flex-col gap-1.5 text-sm">
          <label htmlFor="checklist-hora" className="font-medium">
            Hora <span className="font-normal text-muted-foreground">· opcional, hora de Lima</span>
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              id="checklist-hora"
              type="time"
              value={borrador.hora ?? ""}
              onChange={(event) => poner({ hora: event.target.value || null })}
              className="w-32"
            />
            <span className="text-xs text-muted-foreground">
              {borrador.hora
                ? `Cada día le suena a su responsable a las ${borrador.hora} y, si no lo completa, cada hora (de 8:00 a 20:00) hasta terminarlo.`
                : "Sin hora: no suena, solo aparece en su tablero."}
            </span>
            {borrador.hora && (
              <Button type="button" size="sm" variant="ghost" onClick={() => poner({ hora: null })}>
                Quitar
              </Button>
            )}
          </div>
        </div>

        <label className="flex items-center gap-2 text-sm">
          <Switch checked={borrador.activo} onCheckedChange={(activo) => poner({ activo })} />
          {borrador.activo ? "Activo" : "En pausa: no crea pendientes"}
        </label>

        {error && <p className="m-0 text-sm text-destructive">{error}</p>}

        <div className="flex flex-wrap items-center gap-2 border-t pt-4">
          {editando !== "nuevo" &&
            (confirmando ? (
              <>
                <span className="text-sm text-muted-foreground">¿Borrarlo? Sus pendientes se quedan.</span>
                <Button type="button" size="sm" variant="destructive" onClick={borrar}>
                  Sí, borrar
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => setConfirmando(false)}>
                  No
                </Button>
              </>
            ) : (
              <Button type="button" size="sm" variant="ghost" className="text-destructive" onClick={() => setConfirmando(true)}>
                <Trash2 /> Borrar
              </Button>
            ))}
          <span className="flex-1" />
          <Button type="button" variant="ghost" onClick={() => setEditando(null)}>
            Cancelar
          </Button>
          <Button type="submit" disabled={!listo || guardando}>
            {editando === "nuevo" ? "Programar" : "Guardar"}
          </Button>
        </div>
      </form>
    )
  }

  return (
    <div className="-mx-1 flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-1 pb-1">
      {error && <p className="m-0 text-sm text-destructive">{error}</p>}
      {checklists === null ? (
        <p className="m-0 text-sm text-muted-foreground">Cargando…</p>
      ) : checklists.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed px-6 py-8 text-center text-sm text-muted-foreground">
          <CalendarClock className="size-8 text-muted-foreground/70" />
          Todavía no hay checklists. Programa uno para lo que alguien hace todos los días: abrir la tienda, publicar en redes, cerrar caja…
        </div>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {checklists.map((lista) => {
            const responsable = lista.perfil_id ? perfilesPorId.get(lista.perfil_id) : undefined
            const area = lista.area_id ? areas.find((otra) => otra.id === lista.area_id) : undefined
            return (
              <li key={lista.id} className={cn("flex flex-col gap-3 rounded-xl border bg-card p-4", !lista.activo && "opacity-70")}>
                <div className="flex items-start gap-3">
                  <PerfilAvatar perfil={responsable} size="sm" />
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="truncate font-medium">{lista.titulo}</span>
                    <span className="text-xs text-muted-foreground">
                      {responsable?.nombre ?? "Sin asignar"} · {describirDias(lista.dias)}
                      {lista.hora && ` a las ${lista.hora}`} ·{" "}
                      {lista.casillas.length === 1 ? "1 casilla" : `${lista.casillas.length} casillas`}
                      {area && ` · ${area.nombre}`}
                    </span>
                  </div>
                  <Switch
                    checked={lista.activo}
                    onCheckedChange={(activo) => cambiarActivo(lista, activo)}
                    aria-label={lista.activo ? `Pausar «${lista.titulo}»` : `Activar «${lista.titulo}»`}
                    title={lista.activo ? "Activo" : "En pausa"}
                  />
                  <Button variant="ghost" size="icon-sm" aria-label={`Editar «${lista.titulo}»`} onClick={() => editar(lista)}>
                    <Pencil />
                  </Button>
                </div>
                {lista.historial.length > 0 && (
                  <ol className="m-0 flex list-none flex-row-reverse justify-end gap-1 p-0" aria-label="Últimos días">
                    {lista.historial.map((dia) => {
                      const completo = dia.total > 0 && dia.hechas === dia.total
                      const estado = dia.incumplido_en ? "incumplido" : completo ? "completo" : "en curso"
                      return (
                        <li key={dia.pendiente_id}>
                          <button
                            type="button"
                            title={`${diaDeChecklist(dia.fecha)} · #${dia.numero}: ${dia.hechas} de ${dia.total} (${estado})`}
                            aria-label={`${diaDeChecklist(dia.fecha)}: ${estado}`}
                            onClick={() => {
                              onCerrar()
                              onAbrirPendiente(dia.pendiente_id)
                            }}
                            className={cn(
                              "flex h-9 w-10 flex-col items-center justify-center rounded-md text-[10px] leading-tight font-medium tabular-nums transition-colors",
                              dia.incumplido_en
                                ? "bg-destructive/15 text-destructive hover:bg-destructive/25"
                                : completo
                                  ? "bg-emerald-500/15 text-emerald-700 hover:bg-emerald-500/25 dark:text-emerald-400"
                                  : "bg-muted text-muted-foreground hover:bg-muted/70"
                            )}
                          >
                            <span>{diaCortoDeChecklist(dia.fecha)}</span>
                            <span>
                              {dia.hechas}/{dia.total}
                            </span>
                          </button>
                        </li>
                      )
                    })}
                  </ol>
                )}
              </li>
            )
          })}
        </ul>
      )}
      <Button className="self-start" onClick={() => editar(null)}>
        <Plus /> Programar un checklist
      </Button>
    </div>
  )
}

const porTitulo = (a: Checklist, b: Checklist) => a.titulo.localeCompare(b.titulo, "es", { sensitivity: "base" })
