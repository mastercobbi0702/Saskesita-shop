"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  EXTENSION_POR_MIME,
  TAMANO_MAXIMO,
  esMimeComprobante,
} from "@/lib/archivos/firma-archivo";
import { confirmarSubidaAction, prepararSubidaAction } from "@/lib/datos/acciones-mi-pedido";
import { mensajeDeError } from "@/lib/errores/codigos";

/**
 * Subida del comprobante (spec §5), igual para la invitada por enlace, la
 * clienta con sesión y la dueña: el archivo va DIRECTO a Storage con una URL
 * firmada (no pasa por el límite de 1 MB de las Server Actions) y el servidor
 * revisa sus bytes antes de registrarlo. Las fotos se reducen a 2000 px.
 */
const ACEPTA = Object.keys(EXTENSION_POR_MIME).join(",");
const LADO_MAXIMO = 2000;

/** Reduce una foto grande; si el navegador no puede leerla, la deja igual. */
async function reducir(archivo: File): Promise<Blob> {
  if (!archivo.type.startsWith("image/")) return archivo;
  const imagen = await createImageBitmap(archivo).catch(() => null);
  if (!imagen) return archivo;
  const escala = Math.min(1, LADO_MAXIMO / Math.max(imagen.width, imagen.height));
  if (escala === 1) return archivo;
  const lienzo = document.createElement("canvas");
  lienzo.width = Math.round(imagen.width * escala);
  lienzo.height = Math.round(imagen.height * escala);
  lienzo.getContext("2d")?.drawImage(imagen, 0, 0, lienzo.width, lienzo.height);
  // Si el navegador no codifica ese tipo (p. ej. WEBP en Safari), toBlob da PNG.
  const reducido = await new Promise<Blob | null>((r) => lienzo.toBlob(r, archivo.type, 0.85));
  return reducido && reducido.size < archivo.size ? reducido : archivo;
}

type Fase = "inactivo" | "subiendo" | "exito" | "error";

export function SubirComprobante({
  numero,
  modo = "agregar",
  reemplazaId = null,
  etiqueta = "Subir comprobante",
  late = false,
}: {
  numero: string;
  modo?: "agregar" | "reemplazar";
  reemplazaId?: string | null;
  etiqueta?: string;
  /** El CTA principal de la pantalla late (Sección 3 §3, pieza 4). */
  late?: boolean;
}) {
  const router = useRouter();
  const entrada = useRef<HTMLInputElement>(null);
  const [fase, setFase] = useState<Fase>("inactivo");
  const [error, setError] = useState<string | null>(null);

  function fallar(mensaje: string) {
    setFase("error");
    setError(mensaje);
    if (entrada.current) entrada.current.value = "";
  }

  async function subir(archivo?: File) {
    if (!archivo) return;
    setError(null);
    if (!esMimeComprobante(archivo.type)) return fallar("Sube una foto (JPG, PNG o WEBP) o un PDF.");
    setFase("subiendo");
    // Una acción que rechaza (red caída, origen ajeno) no debe dejar el botón en «Subiendo…».
    try {
      const cuerpo = await reducir(archivo);
      if (cuerpo.size > TAMANO_MAXIMO) return fallar("El archivo pesa más de 5 MB.");
      const prep = await prepararSubidaAction(numero, cuerpo.type, cuerpo.size, modo, reemplazaId);
      if (!prep.ok) return fallar(prep.error);
      // Perezoso: supabase-js (~55 KB br) solo se baja al subir, no con la página.
      const { createClient } = await import("@/lib/supabase/client");
      const { error: errorSubida } = await createClient()
        .storage.from("comprobantes")
        .uploadToSignedUrl(prep.ruta, prep.token, cuerpo, { contentType: cuerpo.type });
      if (errorSubida) return fallar("No se pudo subir el archivo. Revisa tu conexión e inténtalo de nuevo.");
      const conf = await confirmarSubidaAction(numero, prep.ruta, modo, reemplazaId);
      if (!conf.ok) return fallar(conf.error);
      if (entrada.current) entrada.current.value = "";
      setFase("exito");
      router.refresh();
    } catch {
      fallar(mensajeDeError(null));
    }
  }

  const ocupado = fase === "subiendo";
  // Tras el éxito el botón sigue visible: con `router.refresh()` su etiqueta pasa
  // a «Agregar otro comprobante» (pagó en dos transferencias, spec §10 caso 3).
  return (
    <div className="mt-3">
      {fase === "exito" ? (
        <p role="status" className="mb-3 rounded-[12px] border border-[#BFDCC4] bg-[#E6F1E8] px-4 py-3 text-[13.5px] text-verde-osc">
          ¡Comprobante recibido! Lo revisamos pronto.
        </p>
      ) : null}
      <button
        type="button"
        onClick={() => entrada.current?.click()}
        disabled={ocupado}
        className={`${late ? "sk-late " : ""}inline-flex items-center gap-2 rounded-full border border-rosa-vivo bg-rosa-vivo px-[26px] py-[12px] text-[13px] font-semibold uppercase tracking-[0.08em] text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60`}
      >
        {ocupado ? "Subiendo…" : etiqueta}
      </button>
      <input
        ref={entrada}
        type="file"
        accept={ACEPTA}
        aria-label={etiqueta}
        disabled={ocupado}
        className="hidden"
        onChange={(e) => void subir(e.target.files?.[0])}
      />
      <p className="mt-2 text-[12px] text-gris">Foto (JPG, PNG o WEBP) o PDF, de máximo 5 MB.</p>
      {ocupado ? (
        <p role="status" className="sr-only">
          Subiendo tu comprobante…
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="mt-2 rounded-[12px] border border-[#E2C5C5] bg-[#F6E7E7] px-3 py-2 text-[12.5px] text-tinta">
          {error}
        </p>
      ) : null}
    </div>
  );
}
