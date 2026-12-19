import { useState, type ReactNode } from "react"
import { Check, Copy, Plug } from "lucide-react"
import { cn } from "cn"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"

type App = "claude-code" | "chatgpt" | "claude" | "otros"

const APPS: { id: App; nombre: string }[] = [
  { id: "claude-code", nombre: "Claude Code" },
  { id: "chatgpt", nombre: "ChatGPT" },
  { id: "claude", nombre: "Claude" },
  { id: "otros", nombre: "Otros" },
]

// Un texto para copiar (la dirección o un comando), con su botón.
function Copiable({ texto, etiqueta }: { texto: string; etiqueta: string }) {
  const [copiado, setCopiado] = useState(false)
  return (
    <div className="flex items-stretch overflow-hidden rounded-lg border bg-muted/50">
      <code className="min-w-0 flex-1 px-3 py-2 font-mono text-xs leading-5 break-all whitespace-pre-wrap">{texto}</code>
      <button
        type="button"
        aria-label={copiado ? "Copiado" : `Copiar ${etiqueta}`}
        title={`Copiar ${etiqueta}`}
        className="flex shrink-0 items-center border-l px-2.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        onClick={() =>
          navigator.clipboard
            .writeText(texto)
            .then(() => {
              setCopiado(true)
              setTimeout(() => setCopiado(false), 1500)
            })
            .catch(() => toast.error("No se pudo copiar"))
        }
      >
        {copiado ? <Check className="size-4 text-primary" /> : <Copy className="size-4" />}
      </button>
    </div>
  )
}

function Pasos({ children }: { children: ReactNode }) {
  return <ol className="m-0 flex list-none flex-col gap-3 p-0">{children}</ol>
}

function Paso({ n, children }: { n: number; children: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/15 text-xs font-semibold text-primary">{n}</span>
      <div className="flex min-w-0 flex-1 flex-col gap-2 pt-0.5">{children}</div>
    </li>
  )
}

// Cómo conectar Claude Code, ChatGPT, Claude u otro cliente MCP (Codex, Cursor, Gemini CLI…) al servidor MCP de Pendientes (POST /api/pendientes/mcp): la IA ve y
// mueve los pendientes como la persona que se conecta, que entra con su perfil y su contraseña.
export function McpDialog({ abierto, onAbiertoChange }: { abierto: boolean; onAbiertoChange: (abierto: boolean) => void }) {
  const [app, setApp] = useState<App>("claude-code")
  const url = `${window.location.origin}/api/pendientes/mcp`
  const entrar = (
    <span>
      Se abre una página de Pendientes: entra con <strong>tu perfil y tu contraseña</strong> y toca <strong>Permitir</strong>.
    </span>
  )

  return (
    <Dialog open={abierto} onOpenChange={onAbiertoChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Plug className="size-5 text-primary" /> Conectar una IA (MCP)
          </DialogTitle>
          <DialogDescription>
            Para pedirle a una IA (Claude, ChatGPT, Codex, Cursor…) que vea, cree, mueva y comente pendientes, o que suba y vea imágenes y archivos. Actúa como tú: lo que haga
            queda a tu nombre.
          </DialogDescription>
        </DialogHeader>

        <div role="tablist" aria-label="App" className="grid grid-cols-4 gap-1 rounded-lg bg-muted p-1">
          {APPS.map(({ id, nombre }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={app === id}
              onClick={() => setApp(id)}
              className={cn(
                "rounded-md px-2 py-1.5 text-sm font-medium transition-colors",
                app === id ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
              )}
            >
              {nombre}
            </button>
          ))}
        </div>

        <div role="tabpanel" className="flex min-w-0 flex-col gap-4 text-sm">
          {app === "claude-code" && (
            <Pasos>
              <Paso n={1}>
                <span>En la terminal:</span>
                <Copiable etiqueta="el comando" texto={`claude mcp add --transport http pendientes ${url}`} />
              </Paso>
              <Paso n={2}>
                <span>
                  Abre Claude Code, escribe <code className="rounded bg-muted px-1 font-mono text-xs">/mcp</code>, elige <strong>pendientes</strong> y luego{" "}
                  <strong>Authenticate</strong>.
                </span>
              </Paso>
              <Paso n={3}>
                {entrar}
              </Paso>
            </Pasos>
          )}
          {app === "chatgpt" && (
            <Pasos>
              <Paso n={1}>
                <span>
                  En ChatGPT, ve a <strong>Configuración → Apps y conectores → Configuración avanzada</strong> y activa el <strong>Modo desarrollador</strong>{" "}
                  (planes Plus, Pro, Business o Enterprise).
                </span>
              </Paso>
              <Paso n={2}>
                <span>
                    Toca <strong>Crear</strong>, ponle de nombre <strong>Pendientes</strong>, elige autenticación <strong>OAuth</strong> y pega esta dirección:
                  </span>
                <Copiable etiqueta="la dirección" texto={url} />
              </Paso>
              <Paso n={3}>
                {entrar}
              </Paso>
              <Paso n={4}>
                <span>
                  En un chat, toca <strong>+</strong> y elige <strong>Pendientes</strong> (en Modo desarrollador).
                </span>
              </Paso>
            </Pasos>
          )}
          {app === "claude" && (
            <Pasos>
              <Paso n={1}>
                <span>
                  En Claude (web o escritorio), ve a <strong>Configuración → Conectores</strong> y toca <strong>Agregar conector personalizado</strong>.
                </span>
              </Paso>
              <Paso n={2}>
                <span>
                    Ponle de nombre <strong>Pendientes</strong> y pega esta dirección:
                  </span>
                <Copiable etiqueta="la dirección" texto={url} />
              </Paso>
              <Paso n={3}>
                <span>
                  Toca <strong>Conectar</strong>. {entrar}
                </span>
              </Paso>
            </Pasos>
          )}
          {app === "otros" && (
            <Pasos>
              <Paso n={1}>
                <span>
                  Cualquier app con MCP por HTTP sirve. Agrega un servidor MCP remoto llamado <strong>pendientes</strong> con esta dirección:
                </span>
                <Copiable etiqueta="la dirección" texto={url} />
              </Paso>
              <Paso n={2}>
                <span>Por ejemplo, en la terminal (Codex o Gemini CLI):</span>
                <Copiable etiqueta="el comando de Codex" texto={`codex mcp add pendientes --url ${url}\ncodex mcp login pendientes`} />
                <Copiable etiqueta="el comando de Gemini CLI" texto={`gemini mcp add --transport http pendientes ${url}`} />
                <span>O en el JSON de servidores MCP (Cursor, Windsurf y otros):</span>
                <Copiable etiqueta="el JSON" texto={JSON.stringify({ mcpServers: { pendientes: { url } } }, null, 2)} />
              </Paso>
              <Paso n={3}>
                <span>Cuando pida autenticarse (OAuth):</span>
                {entrar}
              </Paso>
            </Pasos>
          )}

          <div className="rounded-lg border bg-muted/30 p-3 text-muted-foreground">
            <p className="m-0 font-medium text-foreground">Pídele, por ejemplo:</p>
            <ul className="m-0 mt-1 flex list-disc flex-col gap-0.5 pl-5">
              <li>«¿Qué tengo pendiente?»</li>
              <li>«Crea un pendiente para arreglar el login y asígnaselo a Favio»</li>
              <li>«Comenta en el #12 que ya está listo para revisar»</li>
              {app === "claude-code" || app === "otros" ? <li>«Sube captura.png a la descripción del #12»</li> : <li>«Mira la imagen del #12 y dime qué falta»</li>}
            </ul>
          </div>
          <p className="m-0 text-xs text-muted-foreground">
            Solo puede borrar tus propios mensajes (del chat y del buzón) y notas de la memoria de la IA; pendientes, no. Para desconectar todas las apps, cambia tu contraseña en Perfiles.
          </p>
        </div>

        <DialogFooter>
          <Button onClick={() => onAbiertoChange(false)}>Listo</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
