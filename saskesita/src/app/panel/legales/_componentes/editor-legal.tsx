"use client";

import { useState, useTransition } from "react";
import { guardarConfigAction } from "@/lib/datos/acciones-config";
import { conFallo } from "@/lib/errores/codigos";
import type { ClaveLegal } from "@/lib/legales/documentos";
import { LONGITUD_MAX_CONTENIDO_LEGAL } from "@/lib/legales/formato";

/**
 * Editor de UN documento legal (/panel/legales). Guarda `{ contenido }` en la
 * clave `legal_*` correspondiente con `guardarConfigAction` y, tras un guardado
 * correcto, hace RECARGA DURA: en Next 16 (bug vercel/next.js#86055) el
 * router.refresh()/push() dentro de la transición de un Server Action puede no
 * commitear nunca; misma solución que el resto del panel (p. ej.
 * botones-validacion.tsx).
 */

const CLASE_INPUT =
  "w-full rounded-[10px] border border-linea bg-white px-3 py-2 text-sm text-tinta outline-none focus:border-dorado";

export function EditorLegal({
  clave,
  titulo,
  rutaPublica,
  inicial,
}: {
  clave: ClaveLegal;
  titulo: string;
  /** Página pública donde se muestra el documento (p. ej. /legal/terminos). */
  rutaPublica: string;
  inicial: string;
}) {
  const [contenido, setContenido] = useState(inicial);
  const [pendiente, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState(false);

  function guardar(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setOk(false);
    startTransition(async () => {
      // conFallo: una red caída no manda el panel al error.tsx ni pierde lo capturado.
      const res = await conFallo(guardarConfigAction(clave, { contenido }));
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setOk(true);
      // Recarga dura a propósito (bug #86055, ver comentario del módulo).
      window.location.reload();
    });
  }

  return (
    <form onSubmit={guardar}>
      <section className="mb-6 rounded-md border border-linea bg-white p-6">
        <h2 className="font-serif text-lg text-tinta">{titulo}</h2>
        <p className="mb-4 mt-1 text-xs text-gris">
          Se publica en{" "}
          <a
            className="text-rosa-osc underline"
            href={rutaPublica}
            target="_blank"
            rel="noopener noreferrer"
          >
            {rutaPublica}
          </a>
          . Formato: párrafos separados por una línea en blanco, «## » para
          subtítulos, «- » para viñetas y **negritas**. Si este editor está
          vacío, la tienda muestra el texto oficial original.
        </p>

        <label className="block">
          <span className="mb-1.5 block text-xs uppercase tracking-wider text-gris">
            Contenido de {titulo}
          </span>
          <textarea
            rows={14}
            value={contenido}
            onChange={(e) => setContenido(e.target.value)}
            maxLength={LONGITUD_MAX_CONTENIDO_LEGAL}
            className={CLASE_INPUT}
          />
        </label>
        <p className="mt-1 text-right text-xs text-gris">
          {contenido.length.toLocaleString("es-MX")} /{" "}
          {LONGITUD_MAX_CONTENIDO_LEGAL.toLocaleString("es-MX")} caracteres
        </p>

        <div className="mt-4 flex items-center justify-end gap-3">
          {ok ? (
            <span role="status" className="text-xs text-verde">
              ✓ Guardado, recargando…
            </span>
          ) : null}
          {error ? (
            <span role="alert" className="text-xs text-rojo">
              {error}
            </span>
          ) : null}
          <button
            type="submit"
            disabled={pendiente}
            className="rounded-full border border-rosa-vivo bg-rosa-vivo px-5 py-2 text-sm text-white transition-colors hover:bg-rosa-vivo/90 disabled:opacity-60"
          >
            {pendiente ? "Guardando…" : "Guardar documento"}
          </button>
        </div>
      </section>
    </form>
  );
}
