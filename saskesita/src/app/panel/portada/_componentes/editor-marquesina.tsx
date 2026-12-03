"use client";

import { useState } from "react";
import { guardarConfigAction } from "@/lib/datos/acciones-config";
import {
  aHoraCentro,
  deHoraCentro,
  MAX_AVISOS,
  MAX_TEXTO,
  type AvisoMarquesina,
} from "@/lib/portada/marquesina";
import { CLASES, MensajesAccion, useAccionPanel } from "../../_componentes/accion-panel";

interface Fila {
  clave: number;
  texto: string;
  desde: string;
  hasta: string;
}

/**
 * Editor de la marquesina (spec panel-hoy §5): hasta 4 avisos de texto plano,
 * con «desde» y «hasta» opcionales en hora del Centro, y una vista previa quieta
 * (la pieza que se mueve, con su botón de pausa, es de la tienda: fase 4).
 */
export function EditorMarquesina({ inicial }: { inicial: AvisoMarquesina[] }) {
  const { pendiente, error, ejecutar } = useAccionPanel();
  const [filas, setFilas] = useState<Fila[]>(() =>
    inicial.map((a, i) => ({ clave: i, texto: a.texto, desde: aHoraCentro(a.inicio_en), hasta: aHoraCentro(a.fin_en) })),
  );
  const [siguiente, setSiguiente] = useState(inicial.length);
  const cambiar = (clave: number, cambio: Partial<Fila>) =>
    setFilas((fs) => fs.map((f) => (f.clave === clave ? { ...f, ...cambio } : f)));
  const vista = filas.map((f) => f.texto.replace(/\s+/g, " ").trim()).filter(Boolean);

  return (
    <section aria-labelledby="marquesina-titulo" className="mb-6 rounded-md border border-linea bg-white p-6">
      <h2 id="marquesina-titulo" className="font-serif text-lg text-tinta">
        Marquesina de avisos
      </h2>
      <p className="mb-4 mt-1 text-xs text-gris">
        Hasta {MAX_AVISOS} avisos de {MAX_TEXTO} caracteres como máximo. «Desde» y «hasta» son opcionales y van en
        hora del Centro. Si no hay avisos vigentes, la tienda no muestra la marquesina.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ejecutar(() =>
            guardarConfigAction("portada", {
              marquesina: filas.map((f) => ({
                texto: f.texto,
                inicio_en: deHoraCentro(f.desde),
                fin_en: deHoraCentro(f.hasta),
              })),
            }),
          );
        }}
        className="space-y-4"
      >
        {filas.map((f, i) => (
          <fieldset key={f.clave} className="rounded-[10px] border border-linea p-4">
            <legend className="px-1 text-xs text-gris">Aviso {i + 1}</legend>
            <label className="block">
              <span className={CLASES.etiqueta}>Texto del aviso {i + 1}</span>
              <input
                value={f.texto}
                maxLength={MAX_TEXTO}
                required
                onChange={(e) => cambiar(f.clave, { texto: e.target.value })}
                className={CLASES.campo}
              />
            </label>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className={CLASES.etiqueta}>Desde (aviso {i + 1})</span>
                <input
                  type="datetime-local"
                  value={f.desde}
                  onChange={(e) => cambiar(f.clave, { desde: e.target.value })}
                  className={CLASES.campo}
                />
              </label>
              <label className="block">
                <span className={CLASES.etiqueta}>Hasta (aviso {i + 1})</span>
                <input
                  type="datetime-local"
                  value={f.hasta}
                  onChange={(e) => cambiar(f.clave, { hasta: e.target.value })}
                  className={CLASES.campo}
                />
              </label>
            </div>
            <button
              type="button"
              onClick={() => setFilas((fs) => fs.filter((x) => x.clave !== f.clave))}
              className={`${CLASES.peligro} mt-3`}
            >
              Quitar aviso {i + 1}
            </button>
          </fieldset>
        ))}

        {filas.length < MAX_AVISOS ? (
          <button
            type="button"
            onClick={() => {
              setFilas((fs) => [...fs, { clave: siguiente, texto: "", desde: "", hasta: "" }]);
              setSiguiente((n) => n + 1);
            }}
            className={CLASES.secundario}
          >
            + Agregar aviso
          </button>
        ) : null}

        <div>
          <p className={CLASES.titulo}>Vista previa</p>
          {vista.length > 0 ? (
            <ul
              aria-label="Vista previa de la marquesina"
              className="flex flex-wrap gap-x-8 gap-y-1 bg-tinta px-4 py-2 text-[12.5px] uppercase tracking-[0.08em] text-[#f4ece0]"
            >
              {vista.map((t, i) => (
                <li key={i}>{t}</li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-gris">Sin avisos: la tienda no muestra la marquesina.</p>
          )}
        </div>

        <button type="submit" disabled={pendiente} className={CLASES.primario}>
          Guardar marquesina
        </button>
        <MensajesAccion pendiente={pendiente} error={error} />
      </form>
    </section>
  );
}
