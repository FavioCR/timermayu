import { useEffect, useState, type FormEvent } from "react"
import { LayoutGrid, LayoutTemplate, MoreVertical, Palette, Pencil, Plus, Tag, Trash2, UserPlus, UsersRound, X } from "lucide-react"

import { PerfilAvatar } from "@/components/perfil-avatar"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { api, COLORES_PERFIL, esNoAutorizado, mensajeDeError, type Area, type Perfil, type PlantillaDeTipos, type TipoDeArea } from "@/lib/api"

// Las que suelen hacer falta, para crearlas con un clic cuando todavía no hay ninguna.
const SUGERIDAS = ["Desarrollo", "RRHH", "Marketing", "Operaciones"]

const porNombre = (a: Area, b: Area) => a.nombre.localeCompare(b.nombre, "es", { sensitivity: "base" })

// Las áreas del equipo (Desarrollo, RRHH, Marketing…): quiénes están en cada una y los tipos de sus pendientes.
// Cualquiera las crea y las cambia, como las etiquetas. Todos ven todas; el área sirve para que cada uno vea primero lo suyo.
export function AreasDialog({
  credenciales,
  abierto,
  onAbiertoChange,
  areas,
  perfiles,
  porArea,
  onAreas,
  onSalir,
}: {
  credenciales: string
  abierto: boolean
  onAbiertoChange: (abierto: boolean) => void
  areas: Area[]
  perfiles: Perfil[]
  // Cuántos pendientes abiertos tiene cada área.
  porArea: Map<string | null, number>
  // Se ve al instante; si el servidor no lo acepta, vuelve a como estaba.
  onAreas: (cambio: (actuales: Area[]) => Area[]) => void
  onSalir: () => void
}) {
  const [nombre, setNombre] = useState("")
  const [renombrando, setRenombrando] = useState<{ id: string; nombre: string } | null>(null)
  const [confirmando, setConfirmando] = useState<string | null>(null)
  const [error, setError] = useState("")
  // El área a la que se le está agregando un tipo, con lo escrito.
  const [nuevoTipo, setNuevoTipo] = useState<{ area: string; clave: string; descripcion: string } | null>(null)
  const [plantillas, setPlantillas] = useState<PlantillaDeTipos[]>([])
  const personas = perfiles.filter((perfil) => perfil.tipo === "persona")

  useEffect(() => {
    if (!abierto || plantillas.length) return
    api.areas.plantillas(credenciales).then(setPlantillas, () => {})
  }, [abierto, credenciales, plantillas.length])

  async function intentar(trabajo: () => Promise<void>) {
    try {
      await trabajo()
      setError("")
      return true
    } catch (err) {
      if (esNoAutorizado(err)) onSalir()
      else setError(mensajeDeError(err))
      return false
    }
  }

  const conArea = (area: Area) => (actuales: Area[]) => [...actuales.filter((a) => a.id !== area.id), area].sort(porNombre)

  const crear = (nuevo: string) =>
    intentar(async () => {
      // Si se llama como una plantilla (Desarrollo, Marketing, Operaciones, RRHH), el servidor le pone sus tipos.
      const area = await api.areas.crear(credenciales, { nombre: nuevo })
      onAreas(conArea(area))
    })

  async function cambiar(area: Area, cambios: Partial<Pick<Area, "nombre" | "color" | "miembros">>) {
    onAreas(conArea({ ...area, ...cambios }))
    const listo = await intentar(async () => {
      onAreas(conArea(await api.areas.actualizar(credenciales, area.id, cambios)))
    })
    if (!listo) onAreas(conArea(area))
  }

  const borrar = (area: Area) =>
    intentar(async () => {
      await api.areas.borrar(credenciales, area.id)
      onAreas((actuales) => actuales.filter((a) => a.id !== area.id))
    })

  // Los tipos: cada cambio devuelve el área con todos los suyos.
  const conTipos = (trabajo: () => Promise<Area>) =>
    intentar(async () => {
      onAreas(conArea(await trabajo()))
    })

  async function agregarTipo(event: FormEvent, area: Area) {
    event.preventDefault()
    if (!nuevoTipo?.clave.trim()) return
    const { clave, descripcion } = nuevoTipo
    if (await conTipos(() => api.areas.tipos.crear(credenciales, area.id, { clave: clave.trim(), descripcion: descripcion.trim() || null }))) {
      setNuevoTipo({ area: area.id, clave: "", descripcion: "" })
    }
  }

  async function enviar(event: FormEvent) {
    event.preventDefault()
    if (!nombre.trim()) return
    if (await crear(nombre.trim())) setNombre("")
  }

  async function guardarNombre(area: Area) {
    const nuevo = renombrando?.nombre.trim()
    setRenombrando(null)
    if (nuevo && nuevo !== area.nombre) await cambiar(area, { nombre: nuevo })
  }

  const faltan = SUGERIDAS.filter((sugerida) => !areas.some((area) => area.nombre.toLowerCase() === sugerida.toLowerCase()))

  return (
    <Dialog
      open={abierto}
      onOpenChange={(siguiente) => {
        setRenombrando(null)
        setConfirmando(null)
        setNuevoTipo(null)
        setError("")
        onAbiertoChange(siguiente)
      }}
    >
      <DialogContent className="flex max-h-[min(44rem,90svh)] flex-col gap-4 sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <LayoutGrid className="size-5 text-primary" /> Áreas
          </DialogTitle>
          <DialogDescription>
            Cada persona está en una o varias áreas y cada pendiente es de una. Todos ven todas; al entrar, cada uno ve primero lo de su área.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={enviar} className="flex gap-2">
          <Input
            aria-label="Nombre del área nueva"
            placeholder="Nueva área (por ejemplo, Marketing)"
            value={nombre}
            maxLength={60}
            onChange={(event) => setNombre(event.target.value)}
          />
          <Button type="submit" disabled={!nombre.trim()}>
            <Plus /> Crear
          </Button>
        </form>
        {faltan.length > 0 && (
          <div className="-mt-2 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            Rápido:
            {faltan.map((sugerida) => (
              <Button key={sugerida} type="button" variant="outline" size="xs" onClick={() => crear(sugerida)}>
                <Plus /> {sugerida}
              </Button>
            ))}
          </div>
        )}

        {error && <p className="m-0 text-sm text-destructive">{error}</p>}

        <ul className="-mx-1 m-0 flex min-h-0 flex-1 list-none flex-col gap-2 overflow-y-auto p-1">
          {areas.length === 0 && (
            <li className="rounded-lg border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
              Todavía no hay áreas: todo el tablero es uno solo. Crea las del equipo y pon a cada persona en la suya.
            </li>
          )}
          {areas.map((area) => {
            const miembros = personas.filter((perfil) => area.miembros.includes(perfil.id))
            const cantidad = porArea.get(area.id) ?? 0
            return (
              <li key={area.id} className="flex flex-col gap-2 rounded-lg border bg-card p-3">
                <div className="flex min-h-8 items-center gap-2">
                  <span className="size-3 shrink-0 rounded-full" style={{ backgroundColor: area.color }} />
                  {renombrando?.id === area.id ? (
                    <Input
                      autoFocus
                      aria-label={`Nuevo nombre de ${area.nombre}`}
                      className="h-8"
                      value={renombrando.nombre}
                      maxLength={60}
                      onChange={(event) => setRenombrando({ id: area.id, nombre: event.target.value })}
                      onBlur={() => guardarNombre(area)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") guardarNombre(area)
                        if (event.key === "Escape") setRenombrando(null)
                      }}
                    />
                  ) : (
                    <p className="m-0 min-w-0 flex-1 truncate font-medium">
                      {area.nombre}
                      <span className="ml-2 text-xs font-normal text-muted-foreground">
                        {cantidad === 1 ? "1 pendiente abierto" : `${cantidad} pendientes abiertos`}
                      </span>
                    </p>
                  )}
                  {confirmando === area.id ? (
                    <div className="flex shrink-0 items-center gap-1">
                      <span className="hidden text-xs text-muted-foreground sm:inline">
                        {cantidad > 0 ? "Sus pendientes quedan sin área." : "¿Borrarla?"}
                      </span>
                      <Button
                        size="xs"
                        variant="destructive"
                        onClick={() => {
                          setConfirmando(null)
                          void borrar(area)
                        }}
                      >
                        Sí, borrar
                      </Button>
                      <Button size="xs" variant="ghost" onClick={() => setConfirmando(null)}>
                        No
                      </Button>
                    </div>
                  ) : (
                    renombrando?.id !== area.id && (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon-sm" className="text-muted-foreground" aria-label={`Opciones de ${area.nombre}`}>
                            <MoreVertical />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="min-w-52">
                          <DropdownMenuItem onSelect={() => window.setTimeout(() => setRenombrando({ id: area.id, nombre: area.nombre }), 0)}>
                            <Pencil /> Renombrar
                          </DropdownMenuItem>
                          <DropdownMenuSub>
                            <DropdownMenuSubTrigger>
                              <Palette /> Color
                            </DropdownMenuSubTrigger>
                            <DropdownMenuSubContent>
                              <DropdownMenuRadioGroup value={area.color.toUpperCase()} onValueChange={(color) => cambiar(area, { color })}>
                                {COLORES_PERFIL.map((opcion) => (
                                  <DropdownMenuRadioItem key={opcion} value={opcion}>
                                    <span className="size-3 rounded-full" style={{ backgroundColor: opcion }} /> {opcion}
                                  </DropdownMenuRadioItem>
                                ))}
                              </DropdownMenuRadioGroup>
                            </DropdownMenuSubContent>
                          </DropdownMenuSub>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem variant="destructive" onSelect={() => setConfirmando(area.id)}>
                            <Trash2 /> Borrar área
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )
                  )}
                </div>
                <div className="ml-1.5 flex min-h-9 items-center gap-2 border-l pl-3 text-sm">
                  <UsersRound className="size-4 shrink-0 text-muted-foreground" />
                  <span className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                    {miembros.length === 0 && <span className="text-muted-foreground">Nadie todavía</span>}
                    {miembros.map((perfil) => (
                      <span key={perfil.id} className="inline-flex items-center gap-1 rounded-full bg-muted py-0.5 pr-2 pl-0.5 text-xs">
                        <PerfilAvatar perfil={perfil} size="sm" /> {perfil.nombre}
                      </span>
                    ))}
                  </span>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="xs" className="shrink-0" aria-label={`Agregar o quitar personas de ${area.nombre}`}>
                        <UserPlus /> Personas
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="min-w-56">
                      <DropdownMenuLabel className="font-normal text-muted-foreground">Personas de {area.nombre}</DropdownMenuLabel>
                      <DropdownMenuSeparator />
                      {personas.map((perfil) => (
                        <DropdownMenuCheckboxItem
                          key={perfil.id}
                          checked={area.miembros.includes(perfil.id)}
                          onSelect={(event) => event.preventDefault()}
                          onCheckedChange={(marcado) =>
                            cambiar(area, {
                              miembros: marcado ? [...area.miembros, perfil.id] : area.miembros.filter((id) => id !== perfil.id),
                            })
                          }
                        >
                          <PerfilAvatar perfil={perfil} size="sm" /> {perfil.nombre}
                        </DropdownMenuCheckboxItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
                <div className="ml-1.5 flex min-h-9 items-start gap-2 border-l pl-3 text-sm">
                  <Tag className="mt-2 size-4 shrink-0 text-muted-foreground" />
                  <span className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 py-1">
                    {area.tipos.length === 0 && <span className="text-muted-foreground">Sin tipos: sus pendientes van sin tipo</span>}
                    {area.tipos.map((tipo) => (
                      <TipoDelArea
                        key={tipo.id ?? tipo.clave}
                        tipo={tipo}
                        onColor={(color) => tipo.id && conTipos(() => api.areas.tipos.actualizar(credenciales, area.id, tipo.id!, { color }))}
                        onQuitar={() => tipo.id && conTipos(() => api.areas.tipos.borrar(credenciales, area.id, tipo.id!))}
                      />
                    ))}
                  </span>
                  <Button
                    variant="ghost"
                    size="xs"
                    className="mt-0.5 shrink-0"
                    aria-label={`Agregar un tipo a ${area.nombre}`}
                    onClick={() => setNuevoTipo(nuevoTipo?.area === area.id ? null : { area: area.id, clave: "", descripcion: "" })}
                  >
                    <Plus /> Tipo
                  </Button>
                  {plantillas.length > 0 && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="xs" className="mt-0.5 shrink-0" aria-label={`Ponerle una plantilla de tipos a ${area.nombre}`}>
                          <LayoutTemplate /> Plantilla
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="max-w-80">
                        <DropdownMenuLabel className="font-normal text-muted-foreground">Agrega los tipos que le falten</DropdownMenuLabel>
                        <DropdownMenuSeparator />
                        {plantillas.map((plantilla) => (
                          <DropdownMenuItem
                            key={plantilla.id}
                            onSelect={() => conTipos(() => api.areas.tipos.crear(credenciales, area.id, { plantilla: plantilla.id }))}
                          >
                            <span className="flex min-w-0 flex-col">
                              {plantilla.nombre}
                              <span className="truncate font-mono text-xs text-muted-foreground">
                                {plantilla.tipos.map((tipo) => tipo.clave).join(" · ")}
                              </span>
                            </span>
                          </DropdownMenuItem>
                        ))}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </div>
                {nuevoTipo?.area === area.id && (
                  <form onSubmit={(event) => agregarTipo(event, area)} className="ml-1.5 flex flex-wrap gap-2 border-l pl-3">
                    <Input
                      autoFocus
                      aria-label="Tipo nuevo"
                      placeholder="Tipo (p. ej. post)"
                      className="h-8 w-36 font-mono placeholder:font-sans"
                      maxLength={20}
                      value={nuevoTipo.clave}
                      onChange={(event) => setNuevoTipo({ ...nuevoTipo, clave: event.target.value.replace(/\s/g, "") })}
                      onKeyDown={(event) => event.key === "Escape" && setNuevoTipo(null)}
                    />
                    <Input
                      aria-label="Qué es"
                      placeholder="Qué es (opcional)"
                      className="h-8 min-w-40 flex-1"
                      maxLength={80}
                      value={nuevoTipo.descripcion}
                      onChange={(event) => setNuevoTipo({ ...nuevoTipo, descripcion: event.target.value })}
                      onKeyDown={(event) => event.key === "Escape" && setNuevoTipo(null)}
                    />
                    <Button type="submit" size="sm" disabled={!nuevoTipo.clave.trim()}>
                      Agregar
                    </Button>
                  </form>
                )}
              </li>
            )
          })}
        </ul>
      </DialogContent>
    </Dialog>
  )
}

// Un tipo del área: su clave en su color. Su menú cambia el color o lo quita (sus pendientes quedan sin tipo).
function TipoDelArea({ tipo, onColor, onQuitar }: { tipo: TipoDeArea; onColor: (color: string) => void; onQuitar: () => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          title={tipo.descripcion ?? undefined}
          aria-label={`Tipo ${tipo.clave}${tipo.descripcion ? `: ${tipo.descripcion}` : ""}`}
          className="inline-flex items-center px-1.5 py-0.5 font-mono text-xs font-semibold outline-none hover:ring-2 hover:ring-current/30 focus-visible:ring-2 focus-visible:ring-ring"
          style={{ color: tipo.color, backgroundColor: `color-mix(in oklab, ${tipo.color} 16%, transparent)` }}
        >
          {tipo.clave}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-52">
        <DropdownMenuLabel className="flex flex-col font-normal">
          <span className="font-mono font-semibold">{tipo.clave}</span>
          {tipo.descripcion && <span className="text-xs text-muted-foreground">{tipo.descripcion}</span>}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <Palette /> Color
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            <DropdownMenuRadioGroup value={tipo.color.toUpperCase()} onValueChange={onColor}>
              {COLORES_PERFIL.map((opcion) => (
                <DropdownMenuRadioItem key={opcion} value={opcion}>
                  <span className="size-3 rounded-full" style={{ backgroundColor: opcion }} /> {opcion}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuItem variant="destructive" onSelect={onQuitar}>
          <X />
          <span className="flex flex-col">
            Quitar tipo
            <span className="text-xs text-muted-foreground">Sus pendientes quedan sin tipo</span>
          </span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
