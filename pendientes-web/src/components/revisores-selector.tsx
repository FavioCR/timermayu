import { useState } from "react"
import { ChevronDown, ScanEye } from "lucide-react"
import { cn } from "cn"

import { PerfilAvatar } from "@/components/perfil-avatar"
import { Button } from "@/components/ui/button"
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import type { Perfil } from "@/lib/api"

// Quiénes revisarán el pendiente: cada vez que llega a Hecho se les pide revisarlo (menos a quien lo movió). Combobox de
// shadcn (Popover + Command) con varios marcados; el botón muestra sus caras.
export function RevisoresSelector({
  personas,
  seleccionados,
  onCambiar,
  className,
  etiqueta = "Revisores",
}: {
  personas: Perfil[]
  seleccionados: string[]
  onCambiar: (ids: string[]) => void
  className?: string
  etiqueta?: string
}) {
  const [abierto, setAbierto] = useState(false)
  const porId = new Map(personas.map((perfil) => [perfil.id, perfil]))
  const elegidos = seleccionados.flatMap((id) => porId.get(id) ?? [])

  function alternar(id: string) {
    onCambiar(seleccionados.includes(id) ? seleccionados.filter((otro) => otro !== id) : [...seleccionados, id])
  }

  const nombres = elegidos.map((perfil) => perfil.nombre).join(", ")

  return (
    <Popover open={abierto} onOpenChange={setAbierto}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={abierto}
          aria-label={nombres ? `${etiqueta}: ${nombres}` : etiqueta}
          title={nombres ? `Se les pedirá revisarlo al pasar a Hecho: ${nombres}` : "Al pasar a Hecho se les pide revisarlo"}
          className={cn("justify-between gap-2 px-3 font-normal dark:bg-input/30", className)}
        >
          <span className="flex min-w-0 items-center gap-2">
            <ScanEye className="text-muted-foreground" />
            {elegidos.length === 0 ? (
              <span className="truncate text-muted-foreground">{etiqueta}</span>
            ) : elegidos.length === 1 ? (
              <>
                <PerfilAvatar perfil={elegidos[0]} size="xs" />
                <span className="truncate">{elegidos[0].nombre}</span>
              </>
            ) : (
              <>
                <span className="flex -space-x-1">
                  {elegidos.slice(0, 3).map((perfil) => (
                    <PerfilAvatar key={perfil.id} perfil={perfil} size="xs" className="ring-2 ring-background" />
                  ))}
                </span>
                <span className="truncate">{elegidos.length} revisores</span>
              </>
            )}
          </span>
          <ChevronDown className="text-muted-foreground" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 p-0">
        <Command>
          <CommandInput placeholder="Busca a alguien…" />
          <CommandList>
            <CommandEmpty>No hay nadie con ese nombre.</CommandEmpty>
            <CommandGroup heading="Se les pide revisarlo al pasar a Hecho">
              {personas.map((perfil) => {
                const marcado = seleccionados.includes(perfil.id)
                return (
                  <CommandItem key={perfil.id} value={perfil.nombre} data-checked={marcado} onSelect={() => alternar(perfil.id)}>
                    <PerfilAvatar perfil={perfil} size="sm" />
                    <span className="min-w-0 flex-1 truncate">{perfil.nombre}</span>
                  </CommandItem>
                )
              })}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
