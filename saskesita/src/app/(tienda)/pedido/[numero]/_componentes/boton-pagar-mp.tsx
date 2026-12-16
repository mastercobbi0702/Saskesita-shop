"use client";

import { useState, useTransition } from "react";
import { iniciarPagoMercadoPagoAction } from "@/lib/datos/acciones-pedido";
import Boton from "@/components/ui/Boton";
import Icono from "@/components/ui/Icono";

/**
 * «Pagar ahora» de un pedido de Mercado Pago que aún no se paga (C-005): si el
 * pago no arrancó en el checkout o la clienta cerró la pestaña, aquí lo
 * reintenta. Autoriza el enlace privado o la sesión, no el correo (3h).
 */
export function BotonPagarMP({ numero }: { numero: string }) {
  const [pendiente, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function pagar() {
    setError(null);
    startTransition(async () => {
      const r = await iniciarPagoMercadoPagoAction(numero);
      if (r.estado === "ok") {
        window.location.href = r.url;
        return;
      }
      // `no_configurado` no trae mensaje: mostramos uno accionable.
      setError(
        r.estado === "error"
          ? r.error
          : "El pago con tarjeta no está disponible ahora mismo. Escríbenos por WhatsApp para completar tu compra.",
      );
    });
  }

  return (
    <div>
      <Boton
        type="button"
        onClick={pagar}
        disabled={pendiente}
        className="block w-full py-[13px] disabled:cursor-not-allowed disabled:opacity-60"
      >
        {pendiente ? "Abriendo Mercado Pago…" : <><Icono nombre="tarjeta" /> Pagar ahora</>}
      </Boton>
      {error ? (
        <p role="alert" className="mt-2 text-sm text-rojo">
          {error}
        </p>
      ) : null}
    </div>
  );
}
