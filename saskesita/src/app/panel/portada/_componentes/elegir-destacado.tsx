"use client";

import { useState } from "react";
import { destacarProductoAction } from "@/lib/datos/acciones-portada";
import { CLASES, MensajesAccion, useAccionPanel } from "../../_componentes/accion-panel";

/**
 * «Colección destacada del héroe» (spec panel-hoy §5): un producto activo con
 * foto. Sin elegir, la portada usa el producto comprable más nuevo con foto.
 */
export function ElegirDestacado({
  candidatos,
  actual,
}: {
  candidatos: { id: string; nombre: string }[];
  actual: string | null;
}) {
  const { pendiente, error, ejecutar } = useAccionPanel();
  const [elegido, setElegido] = useState(actual ?? "");

  return (
    <section aria-labelledby="destacado-titulo" className="mb-6 rounded-md border border-linea bg-white p-6">
      <h2 id="destacado-titulo" className="font-serif text-lg text-tinta">
        Colección destacada del héroe
      </h2>
      <p className="mb-4 mt-1 text-xs text-gris">
        Solo aparecen los productos activos con foto. Si no eliges ninguno, la portada usa el más nuevo con foto
        que se pueda comprar.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ejecutar(() => destacarProductoAction(elegido === "" ? null : elegido));
        }}
        className="space-y-3"
      >
        <label className="block">
          <span className={CLASES.etiqueta}>Producto destacado</span>
          <select value={elegido} onChange={(e) => setElegido(e.target.value)} className={CLASES.campo}>
            <option value="">Ninguno: la portada usa el más nuevo con foto</option>
            {candidatos.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nombre}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" disabled={pendiente || elegido === (actual ?? "")} className={CLASES.primario}>
          Guardar destacado
        </button>
        <MensajesAccion pendiente={pendiente} error={error} />
      </form>
    </section>
  );
}
