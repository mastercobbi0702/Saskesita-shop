"use client";

import { useState, useTransition } from "react";
import { iniciarPagoMercadoPagoAction } from "@/lib/datos/acciones-pedido";
import Boton from "@/components/ui/Boton";

/**
 * Botón "Pagar ahora" para un pedido de Mercado Pago que aún no se ha pagado.
 *
 * Es la red de recuperación del hallazgo de auditoría C-005: si el pago no
 * pudo iniciarse durante el checkout (o el cliente cerró la pestaña antes de
 * pagar), aquí puede reintentarlo sin depender del correo con el enlace —que
 * hoy no llega si Resend no está configurado—.
 *
 * `email` es el secreto que autoriza a re-generar el enlace de pago del pedido.
 */
export function BotonPagarMP({
  numero,
  email,
}: {
  numero: string;
  email: string;
}) {
  const [pendiente, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function pagar() {
    setError(null);
    startTransition(async () => {
      const r = await iniciarPagoMercadoPagoAction(numero, email);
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
        {pendiente ? "Abriendo Mercado Pago…" : "💳 Pagar ahora"}
      </Boton>
      {error ? (
        <p role="alert" className="mt-2 text-sm text-rojo">
          {error}
        </p>
      ) : null}
    </div>
  );
}
