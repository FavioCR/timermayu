import { useState, type FormEvent } from "react"
import { Check, GitCommitHorizontal, LayoutGrid, MoreVertical, Palette, Pencil, Plus, Trash2, UserPlus, UsersRound } from "lucide-react"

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
import { api, COLORES_PERFIL, esNoAutorizado, mensajeDeError, type Area, type Perfil } from "@/lib/api"

// Las que suelen hacer falta, para crearlas con un clic cuando todavía no hay ninguna.
const SUGERIDAS = ["Desarrollo", "RRHH", "Marketing", "Operaciones"]

const porNombre = (a: Area, b: Area) => a.nombre.localeCompare(b.nombre, "es", { sensitivity: "base" })

// Las áreas del equipo (Desarrollo, RRHH, Marketing…): quiénes están en cada una y si sus pendientes llevan tipo de commit.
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
  const personas = perfiles.filter((perfil) => perfil.tipo === "persona")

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
      const area = await api.areas.crear(credenciales, { nombre: nuevo, usa_tipos: nuevo.toLowerCase() === "desarrollo" })
      onAreas(conArea(area))
    })

  async function cambiar(area: Area, cambios: Partial<Pick<Area, "nombre" | "color" | "usa_tipos" | "miembros">>) {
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
                          <DropdownMenuCheckboxItem checked={area.usa_tipos} onCheckedChange={(usa) => cambiar(area, { usa_tipos: usa === true })}>
                            <GitCommitHorizontal />
                            <span className="flex flex-col">
                              Tipos de commit
                              <span className="text-xs text-muted-foreground">feat, fix… (para Desarrollo)</span>
                            </span>
                          </DropdownMenuCheckboxItem>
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
                {area.usa_tipos && (
                  <p className="m-0 ml-1.5 flex items-center gap-1 border-l pl-3 text-xs text-muted-foreground">
                    <Check className="size-3" /> Sus pendientes llevan tipo de commit (feat, fix…).
                  </p>
                )}
              </li>
            )
          })}
        </ul>
      </DialogContent>
    </Dialog>
  )
}
