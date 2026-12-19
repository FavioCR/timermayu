import { useState } from "react"
import { Plus, SmilePlus } from "lucide-react"
import { cn } from "cn"

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import type { MensajeBuzon } from "@/lib/api"

// Los de siempre, a un toque; los demás, con el +.
const RAPIDAS = ["👍", "❤️", "😂", "😮", "😢", "🙏"]
const MAS = (
  "😀 😁 😅 🤣 😊 😍 🥰 😘 😎 🤩 🥳 🤔 🤨 😐 🙄 😬 😴 😭 😡 🤯 😱 🥺 🤗 🤭 🫡 🤝 👏 🙌 👌 ✌️ 🤞 💪 👀 👋 👎 🫶 " +
  "🔥 ✨ 🎉 🎂 🏆 🚀 💯 ✅ ❌ ❓ ❗ 💡 📌 ⏰ ☕ 🍕 🍻 💙 💚 💛 🧡 💜 🖤 💔"
).split(" ")

const boton = "flex items-center justify-center rounded-full outline-none transition-transform hover:scale-110 focus-visible:ring-2 focus-visible:ring-ring"

// La carita al lado de un mensaje: elegir la que ya se puso la quita.
export function BotonReaccionar({ mensaje, className, onReaccionar }: { mensaje: MensajeBuzon; className?: string; onReaccionar: (emoji: string | null) => void }) {
  const [abierto, setAbierto] = useState(false)
  const [todos, setTodos] = useState(false)
  const mia = mensaje.reacciones.find((r) => r.mia)?.emoji
  const opcion = (emoji: string) => (
    <button
      key={emoji}
      type="button"
      aria-label={mia === emoji ? `Quitar ${emoji}` : `Reaccionar con ${emoji}`}
      aria-pressed={mia === emoji}
      className={cn(boton, "size-9 text-xl", mia === emoji && "bg-primary/20")}
      onClick={() => {
        setAbierto(false)
        onReaccionar(mia === emoji ? null : emoji)
      }}
    >
      {emoji}
    </button>
  )
  return (
    <Popover
      open={abierto}
      onOpenChange={(abre) => {
        setAbierto(abre)
        if (abre) setTodos(false)
      }}
    >
      <PopoverTrigger asChild>
        <button type="button" className={className} aria-label="Reaccionar" title="Reaccionar">
          <SmilePlus className="size-3.5" />
        </button>
      </PopoverTrigger>
      <PopoverContent side="top" align={mensaje.mio ? "end" : "start"} className={cn("w-auto gap-1 p-1", !todos && "rounded-full")}>
        <div className="flex items-center gap-0.5">
          {RAPIDAS.map(opcion)}
          {!todos && (
            <button type="button" aria-label="Más emojis" title="Más emojis" className={cn(boton, "size-9 bg-muted text-muted-foreground")} onClick={() => setTodos(true)}>
              <Plus className="size-4" />
            </button>
          )}
        </div>
        {todos && <div className="grid max-h-52 grid-cols-6 gap-0.5 overflow-y-auto border-t pt-1">{MAS.map(opcion)}</div>}
      </PopoverContent>
    </Popover>
  )
}

// Las reacciones de un mensaje, pegadas al borde de su burbuja; al tocarlas se ve de quién es cada una.
export function Reacciones({ mensaje, onReaccionar }: { mensaje: MensajeBuzon; onReaccionar: (emoji: string | null) => void }) {
  const [abierto, setAbierto] = useState(false)
  const { reacciones, mio } = mensaje
  if (reacciones.length === 0) return null
  const distintos = [...new Set(reacciones.map((r) => r.emoji))]
  return (
    <Popover open={abierto} onOpenChange={setAbierto}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`Reacciones: ${reacciones.map((r) => `${r.emoji} ${r.mia ? "tú" : r.autor}`).join(", ")}`}
          className={cn(
            "relative -mt-1.5 flex h-6 items-center gap-0.5 rounded-full border bg-popover px-1.5 text-sm leading-none shadow-xs outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring",
            mio ? "mr-2" : "ml-2"
          )}
        >
          {distintos.slice(0, 4).map((emoji) => (
            <span key={emoji}>{emoji}</span>
          ))}
          {reacciones.length > 1 && <span className="pl-0.5 text-xs text-muted-foreground tabular-nums">{reacciones.length}</span>}
        </button>
      </PopoverTrigger>
      <PopoverContent align={mio ? "end" : "start"} className="w-56 gap-0 p-1">
        <ul className="m-0 flex max-h-60 list-none flex-col overflow-y-auto p-0">
          {reacciones.map((r, i) => (
            <li key={r.perfil_id ?? `anonimo-${i}`}>
              {r.mia ? (
                <button
                  type="button"
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left outline-none hover:bg-accent focus-visible:bg-accent"
                  onClick={() => {
                    setAbierto(false)
                    onReaccionar(null)
                  }}
                >
                  <span className="min-w-0 flex-1">
                    Tú <span className="block text-xs text-muted-foreground">Toca para quitarla</span>
                  </span>
                  <span className="text-lg leading-none">{r.emoji}</span>
                </button>
              ) : (
                <span className="flex items-center gap-2 px-2 py-1.5">
                  <span className="min-w-0 flex-1 truncate">{r.autor}</span>
                  <span className="text-lg leading-none">{r.emoji}</span>
                </span>
              )}
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  )
}
