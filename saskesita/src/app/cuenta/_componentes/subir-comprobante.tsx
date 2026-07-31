"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { registrarComprobanteAction } from "@/lib/datos/acciones-comprobante";

/**
 * Subida de comprobante de transferencia (Client Component reutilizable).
 *
 * Lo usan tanto la liquidación de preventas (`/cuenta/preventas`) como el
 * detalle de pedido del cliente (`/cuenta/pedidos/[numero]`). Encapsula los dos
 * pasos:
 *   1. Sube el archivo al bucket PRIVADO `comprobantes` de Storage. La ruta
 *      DEBE empezar por el `auth.uid()` (`userId`) o la política RLS la rechaza.
 *   2. Registra la referencia en BD con `registrarComprobanteAction(pagoId, ruta)`.
 *
 * Tras éxito refresca la ruta (`router.refresh`) para que el Server Component
 * padre vuelva a leer el estado (ya con comprobante) y, si se pasó, dispara
 * `onSubido`. Estados de carga/éxito/error accesibles (`role="status"`/`"alert"`).
 */

/** Límite de tamaño del comprobante (5 MB), igual que la restricción del bucket. */
const MAX_BYTES = 5 * 1024 * 1024;

/** Tipos aceptados: imágenes (foto del comprobante) o PDF (recibo del banco). */
const TIPOS_ACEPTADOS = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "application/pdf",
];
// Deriva el atributo `accept` del <input> de la lista única (evita divergencia).
const ACCEPT_INPUT = TIPOS_ACEPTADOS.join(",");

/** Estado interno del control de subida. */
type Fase = "inactivo" | "subiendo" | "exito" | "error";

export function SubirComprobante({
  pagoId,
  userId,
  onSubido,
}: {
  /** Id del pago al que se asocia el comprobante. */
  pagoId: string;
  /** `auth.uid()` del cliente; primer segmento OBLIGATORIO de la ruta de Storage. */
  userId: string;
  /** Callback opcional tras registrar el comprobante con éxito. */
  onSubido?: () => void;
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [fase, setFase] = useState<Fase>("inactivo");
  const [error, setError] = useState<string | null>(null);
  const [pendiente, startTransition] = useTransition();

  async function manejarArchivo(lista: FileList | null) {
    const file = lista?.[0];
    if (!file) return;

    setError(null);

    // Validación de tipo y tamaño en cliente (la RLS y el bucket validan de nuevo).
    if (!TIPOS_ACEPTADOS.includes(file.type)) {
      setFase("error");
      setError("Sube una imagen (JPG, PNG, WEBP) o un PDF.");
      return;
    }
    if (file.size > MAX_BYTES) {
      setFase("error");
      setError("El archivo supera el límite de 5 MB.");
      return;
    }

    setFase("subiendo");

    const supabase = createClient();
    const ext = file.name.split(".").pop()?.toLowerCase() ?? "jpg";
    // Convención OBLIGATORIA: el primer segmento es el auth.uid() (lo exige RLS).
    const ruta = `${userId}/${pagoId}-${Date.now()}.${ext}`;

    const { error: errSubida } = await supabase.storage
      .from("comprobantes")
      .upload(ruta, file, { cacheControl: "3600", upsert: false });

    if (errSubida) {
      setFase("error");
      setError("No se pudo subir el archivo. Inténtalo de nuevo.");
      return;
    }

    // Subido OK: registramos la referencia en BD dentro de una transición.
    startTransition(async () => {
      const r = await registrarComprobanteAction(pagoId, ruta);
      if (r.ok) {
        setFase("exito");
        onSubido?.();
        router.refresh();
      } else {
        setFase("error");
        setError(r.error);
      }
      // Permite reintentar con el mismo archivo si hizo falta.
      if (inputRef.current) inputRef.current.value = "";
    });
  }

  const ocupado = fase === "subiendo" || pendiente;

  // Tras el éxito mostramos una confirmación amable y ocultamos el control.
  if (fase === "exito") {
    return (
      <div
        role="status"
        className="rounded-[12px] border border-[#BFDCC4] bg-[#E6F1E8] px-4 py-3 text-[13.5px] text-verde"
      >
        ¡Comprobante recibido! Lo validamos pronto. 💌
      </div>
    );
  }

  return (
    <div>
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        disabled={ocupado}
        className="inline-flex items-center gap-2 rounded-full border border-rosa-vivo bg-rosa-vivo px-[26px] py-[12px] text-[13px] font-semibold uppercase tracking-[0.08em] text-white transition-all duration-200 hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {ocupado ? "Subiendo…" : "📎 Subir comprobante"}
      </button>

      <input
        ref={inputRef}
        type="file"
        accept={ACCEPT_INPUT}
        onChange={(e) => void manejarArchivo(e.target.files)}
        disabled={ocupado}
        className="hidden"
        aria-label="Archivo del comprobante de transferencia"
      />

      <p className="mt-2 text-[12px] text-gris">
        Imagen (JPG, PNG, WEBP) o PDF, máx. 5 MB.
      </p>

      {ocupado ? (
        <p role="status" className="mt-2 text-[12.5px] text-gris">
          Subiendo tu comprobante…
        </p>
      ) : null}

      {fase === "error" && error ? (
        <p
          role="alert"
          className="mt-2 rounded-[12px] border border-[#E2C5C5] bg-[#F6E7E7] px-3 py-2 text-[12.5px] text-rojo"
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}
