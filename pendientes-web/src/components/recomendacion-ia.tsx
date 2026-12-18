import { useState, type ReactNode } from "react";
import {
  CalendarClock,
  Check,
  CopyPlus,
  ListChecks,
  Loader2,
  Sparkles,
  Trash2,
  type LucideIcon,
} from "lucide-react";
import { cn } from "cn";

import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import type { AccionRecomendada, Comentario } from "@/lib/api";
import { fechaCompleta, haceCuanto } from "@/lib/actividad";
import { describirDias } from "@/lib/checklists";

const POR_TIPO: Record<
  AccionRecomendada["tipo"],
  { nombre: string; boton: string; hecha: string; Icono: LucideIcon }
> = {
  programar_checklist: {
    nombre: "Programar checklist",
    boton: "Programar",
    hecha: "Lo programó",
    Icono: CalendarClock,
  },
  crear_pendiente: {
    nombre: "Crear pendiente",
    boton: "Crear",
    hecha: "Lo creó",
    Icono: CopyPlus,
  },
  agregar_casillas: {
    nombre: "Agregar casillas",
    boton: "Agregar",
    hecha: "Las agregó",
    Icono: ListChecks,
  },
};
const MAX_CASILLAS_VISIBLES = 6;

// El avatar de la IA en el chat.
export function AvatarIA({ className }: { className?: string }) {
  return (
    <Avatar size="sm" title="IA" className={className}>
      <AvatarFallback className="bg-primary/15 text-primary">
        <Sparkles className="size-3.5" />
      </AvatarFallback>
    </Avatar>
  );
}

// Mientras la IA lee el pendiente para recomendar.
export function PensandoIA() {
  return (
    <div className="flex gap-2" role="status">
      <AvatarIA />
      <p className="m-0 flex items-center gap-2 rounded-2xl rounded-tl-sm bg-muted px-3 py-2 text-sm text-muted-foreground">
        <Loader2 className="size-3.5 animate-spin" /> Leyendo el pendiente para
        recomendar cómo abordarlo…
      </p>
    </div>
  );
}

function Accion({
  accion,
  puedeHacer,
  onHacer,
  onAbrir,
}: {
  accion: AccionRecomendada;
  puedeHacer: boolean;
  onHacer: () => Promise<void>;
  onAbrir: (pendienteId: string) => void;
}) {
  const [haciendo, setHaciendo] = useState(false);
  const { nombre, boton, hecha, Icono } = POR_TIPO[accion.tipo];
  const datos = [
    accion.tipo === "programar_checklist" &&
      accion.dias.length > 0 &&
      describirDias(accion.dias),
    accion.hora && `a las ${accion.hora}`,
    accion.responsable,
    accion.proyecto,
  ].filter(Boolean);
  const casillas = accion.casillas.slice(0, MAX_CASILLAS_VISIBLES);
  const sobran = accion.casillas.length - casillas.length;

  async function hacer() {
    setHaciendo(true);
    try {
      await onHacer();
    } finally {
      setHaciendo(false);
    }
  }

  return (
    <li
      className={cn(
        "flex flex-col gap-1 rounded-lg border bg-background p-2.5",
        accion.hecha && "opacity-70",
      )}
    >
      <div className="flex items-start gap-2">
        <Icono className="mt-0.5 size-4 shrink-0 text-primary" />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
            {nombre}
          </span>
          {accion.titulo && (
            <span className="font-medium break-words">{accion.titulo}</span>
          )}
          {datos.length > 0 && (
            <span className="text-xs text-muted-foreground">
              {datos.join(" · ")}
            </span>
          )}
        </div>
        {accion.hecha ? (
          <span
            className="flex shrink-0 items-center gap-1 text-xs text-emerald-600 dark:text-emerald-400"
            title={fechaCompleta.format(new Date(accion.hecha.en))}
          >
            <Check className="size-3.5" />
            {accion.hecha.pendiente_id ? (
              <button
                type="button"
                className="font-medium hover:underline"
                onClick={() => onAbrir(accion.hecha!.pendiente_id!)}
              >
                #{accion.hecha.numero}
              </button>
            ) : (
              `${hecha} ${accion.hecha.por}`
            )}
          </span>
        ) : (
          puedeHacer && (
            <Button
              size="xs"
              className="shrink-0"
              disabled={haciendo}
              onClick={hacer}
            >
              {haciendo && <Loader2 className="animate-spin" />}
              {boton}
            </Button>
          )
        )}
      </div>
      {accion.detalle && (
        <p className="m-0 line-clamp-3 text-xs whitespace-pre-line text-muted-foreground">
          {accion.detalle}
        </p>
      )}
      {casillas.length > 0 && (
        <ul className="m-0 flex list-none flex-col gap-0.5 p-0 text-xs">
          {casillas.map((casilla, i) => (
            <li key={i} className="flex items-center gap-1.5">
              <span className="size-3 shrink-0 rounded-[3px] border border-muted-foreground/50" />
              <span className="break-words">{casilla}</span>
            </li>
          ))}
          {sobran > 0 && (
            <li className="text-muted-foreground">y {sobran} más</li>
          )}
        </ul>
      )}
      {accion.motivo && (
        <p className="m-0 text-xs text-muted-foreground italic">
          {accion.motivo}
        </p>
      )}
    </li>
  );
}

// El mensaje de la IA de /recomendar: cómo abordar el pendiente y, debajo, las acciones que propone, cada una con su botón.
// Lo borra quien la pidió.
export function RecomendacionIA({
  comentario,
  texto,
  yo,
  onHacer,
  onAbrir,
  onBorrar,
}: {
  comentario: Comentario & {
    recomendacion: NonNullable<Comentario["recomendacion"]>;
  };
  // El texto del mensaje ya con su formato (enlaces, #N…).
  texto: ReactNode;
  yo: string | null;
  onHacer: (indice: number) => Promise<void>;
  onAbrir: (pendienteId: string) => void;
  onBorrar: () => void;
}) {
  const [confirmando, setConfirmando] = useState(false);
  const { recomendacion } = comentario;
  return (
    <div className="group flex gap-2">
      <AvatarIA />
      <div className="flex max-w-[92%] min-w-0 flex-1 flex-col gap-1">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <span className="font-medium text-foreground">IA</span>
          <span>
            {recomendacion.automatica
              ? "recomendación automática"
              : `recomendación que pidió ${recomendacion.pedida_por_id === yo ? "tú" : recomendacion.pedida_por}`}
          </span>
          <time
            dateTime={comentario.creado_en}
            title={fechaCompleta.format(new Date(comentario.creado_en))}
          >
            {haceCuanto(comentario.creado_en)}
          </time>
          {recomendacion.pedida_por_id === yo &&
            (confirmando ? (
              <span className="flex items-center gap-1">
                <Button size="xs" variant="destructive" onClick={onBorrar}>
                  Borrar
                </Button>
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => setConfirmando(false)}
                >
                  No
                </Button>
              </span>
            ) : (
              <button
                type="button"
                aria-label="Borrar la recomendación"
                className="rounded-sm opacity-0 outline-none group-hover:opacity-100 hover:text-destructive focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring [@media(hover:none)]:opacity-100"
                onClick={() => setConfirmando(true)}
              >
                <Trash2 className="size-3.5" />
              </button>
            ))}
        </div>
        <div className="flex max-w-full min-w-0 flex-col gap-2 rounded-2xl rounded-tl-sm border border-primary/25 bg-primary/5 px-3 py-2 text-sm">
          {texto}
          {recomendacion.acciones.length > 0 && (
            <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
              {recomendacion.acciones.map((accion, indice) => (
                <Accion
                  key={indice}
                  accion={accion}
                  puedeHacer={yo !== null}
                  onHacer={() => onHacer(indice)}
                  onAbrir={onAbrir}
                />
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
