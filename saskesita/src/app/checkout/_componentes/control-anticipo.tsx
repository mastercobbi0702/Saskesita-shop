"use client";

import { pesos } from "@/lib/formato";
import type { RenglonPreventa } from "@/lib/checkout/resumen";

/**
 * Anticipo de un renglón de preventa: «mínimo $X · hasta $Y» con «Pagar
 * completo» (§9.1). El valor fuera de rango se acota al salir del campo; el
 * monto que se cobra lo vuelve a validar crear_pedido.
 */
export function ControlAnticipo({
  renglon,
  nombre,
  valor,
  onCambiar,
}: {
  renglon: RenglonPreventa;
  nombre: string;
  valor: number | undefined;
  onCambiar: (v: number | undefined) => void;
}) {
  const id = `anticipo-${renglon.varianteId}`;
  return (
    <div className="my-[8px] rounded-[12px] border border-[#E6CDD4] bg-rosa-suave p-[12px_14px] text-[12.5px] text-[#5a4750]">
      <label htmlFor={id} className="block font-semibold text-tinta">
        Anticipo de hoy · {nombre}
      </label>
      <div className="mt-2 flex items-center gap-2">
        <input
          id={id}
          type="number"
          inputMode="decimal"
          step="0.01"
          min={renglon.minimo}
          max={renglon.maximo}
          value={valor ?? renglon.minimo}
          onChange={(e) => {
            const n = e.target.valueAsNumber;
            onCambiar(Number.isFinite(n) ? n : undefined);
          }}
          onBlur={() => onCambiar(renglon.elegido)}
          aria-describedby={`${id}-ayuda`}
          className="min-w-0 flex-1 rounded-[10px] border border-linea bg-white px-3 py-2 text-[14px] text-tinta outline-none focus:border-rosa-vivo"
        />
        {/* text-rosa-osc: rosa-vivo no llega a 4.5:1 sobre bg-rosa-suave (globals.css). */}
        <button
          type="button"
          onClick={() => onCambiar(renglon.maximo)}
          className="shrink-0 rounded-[10px] border border-rosa-vivo px-3 py-2 text-[12.5px] font-medium text-rosa-osc hover:bg-white"
        >
          Pagar completo
        </button>
      </div>
      <p id={`${id}-ayuda`} className="mt-1">
        mínimo {pesos(renglon.minimo)} · hasta {pesos(renglon.maximo)}
      </p>
    </div>
  );
}
