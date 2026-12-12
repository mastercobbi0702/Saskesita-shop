"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { pedirEnvioExistenciaAction } from "@/lib/datos/acciones-mi-pedido";
import { conFallo } from "@/lib/errores/codigos";
import { pesos } from "@/lib/formato";

/**
 * Pedido mixto con la preventa atrasada (A.1.1, decisión 7; legal §3.8): la
 * clienta elige esperar o que le enviemos ya lo de existencia, pagando ella ese
 * envío. «Esperar» no cambia nada y la tarjeta sigue aquí por si cambia de idea.
 */
export function MixtoAtrasado({ numero, costo, activo }: { numero: string; costo: number; activo: boolean }) {
  const router = useRouter();
  const [espera, setEspera] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendiente, iniciar] = useTransition();
  // Sin tarifa configurada el envío aparte no cuesta: no se pinta «$0.00 y lo pagas tú».
  const conCosto = costo > 0;

  const enviarYa = () =>
    iniciar(async () => {
      setError(null);
      const r = await conFallo(pedirEnvioExistenciaAction(numero));
      if (!r.ok) return setError(r.error);
      router.refresh();
    });

  return (
    <div className="mt-4 rounded-[12px] border border-linea bg-crema p-5">
      <h3 className="mb-2 font-serif text-[16px] text-tinta">Tu preventa se atrasó</h3>
      {activo ? (
        <p className="text-[13.5px] text-gris">
          Tus piezas en existencia siguen apartadas. Puedes esperar y recibir todo junto, sin costo extra, o que te
          enviemos ya lo de existencia
          {conCosto ? `: ese segundo envío cuesta ${pesos(costo)} y lo pagas tú.` : ", sin costo extra."}
        </p>
      ) : null}
      {espera ? (
        <p role="status" className="mt-2 text-[13.5px] text-tinta">
          Perfecto: seguimos esperando tu preventa. Si cambias de opinión, vuelve aquí.
        </p>
      ) : null}
      <div className="mt-3 flex flex-wrap gap-3">
        <button type="button" onClick={() => setEspera(true)} className="rounded-full border border-linea px-5 py-2 text-[13px] text-tinta hover:bg-white">
          Esperar y recibir todo junto
        </button>
        <button type="button" onClick={enviarYa} disabled={pendiente} className="rounded-full border border-rosa-vivo px-5 py-2 text-[13px] font-semibold text-rosa-vivo hover:bg-rosa-suave disabled:opacity-60">
          Enviarme ya lo de existencia{conCosto ? ` (${pesos(costo)})` : ""}
        </button>
      </div>
      {error ? (
        <p role="alert" className="mt-3 rounded-[10px] border border-[#E2C5C5] bg-[#F6E7E7] px-3 py-2 text-[13px] text-tinta">
          {error}
        </p>
      ) : null}
    </div>
  );
}
