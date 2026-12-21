"use client";

import { useState } from "react";
import {
  confirmarAdjuntoPanelAction,
  loViEnMiBancoAction,
  prepararAdjuntoPanelAction,
} from "@/lib/datos/acciones-revision";
import { fechaDia } from "@/lib/plazos/formato";
import { createClient } from "@/lib/supabase/client";
import { CLASES, MensajesAccion, useAccionPanel } from "../../_componentes/accion-panel";
import { useHoyTienda } from "../../_componentes/ahora-local";

const ACEPTA = "image/png,image/jpeg,image/webp,application/pdf";

/**
 * «Adjuntar comprobante de WhatsApp» y «Lo vi en mi banco» (spec §5 «La dueña»).
 * El archivo sube directo a Storage con la URL firmada (sin el límite de 1 MB
 * de las Server Actions) y el servidor revisa los bytes antes de registrarlo.
 * shortcut: no reduce imágenes en el navegador como la tienda web; si los adjuntos pesan, reutilizar la reducción de SubirComprobante (3g).
 *
 * B7-bis T5: el saldo que cerró el vencimiento de la preventa (detalle del pedido, casoSaldoVencido) pide
 * la fecha, que decide si se quita la pena (`pideFecha`), y en un mixto vivo no deja una posterior al fin
 * de su gracia (`fechaHasta`): la BD no reabriría el pago. Se revisa antes de subir el archivo.
 */
export function AdjuntarComprobante({
  pagoId,
  pedidoId,
  pideFecha = false,
  fechaHasta = null,
}: {
  pagoId: string;
  pedidoId: string;
  pideFecha?: boolean;
  fechaHasta?: string | null;
}) {
  const { pendiente, error, ejecutar, avisar } = useAccionPanel();
  const [modo, setModo] = useState<null | "archivo" | "banco">(null);
  const [archivo, setArchivo] = useState<File | null>(null);
  const [nota, setNota] = useState("");
  const [fecha, setFecha] = useState("");
  const hoy = useHoyTienda();

  async function subir(f: File) {
    const prep = await prepararAdjuntoPanelAction({ pagoId, mime: f.type, tamano: f.size });
    if (!prep.ok) return prep;
    const { error: fallo } = await createClient()
      .storage.from("comprobantes")
      .uploadToSignedUrl(prep.datos.ruta, prep.datos.token, f, { contentType: f.type });
    if (fallo) return { ok: false, error: "No se pudo subir el archivo. Intenta de nuevo." };
    return confirmarAdjuntoPanelAction({ pagoId, ruta: prep.datos.ruta, nota, fechaTransferencia: fecha || null });
  }

  /** Lo que falla de la fecha, o null (B7-bis T5). */
  function faltaFecha(): string | null {
    if (pideFecha && !fecha) return "Escribe la fecha de la transferencia: con ella se sabe si entró a tiempo.";
    if (fechaHasta && fecha > fechaHasta) {
      return `Esa transferencia entró después del ${fechaDia(fechaHasta)}, fin de su gracia: la pena se queda y este saldo ya no acepta comprobante.`;
    }
    return null;
  }

  // Al abrir, el formulario arranca vacío: «Volver» no deja el archivo, la nota ni la fecha de la vez anterior.
  function abrir(cual: null | "archivo" | "banco") {
    avisar(null);
    setArchivo(null);
    setNota("");
    setFecha("");
    setModo(cual);
  }

  const campoFecha = (
    <label className="block">
      <span className={CLASES.etiqueta}>Fecha de la transferencia (de tu estado de cuenta)</span>
      <input
        type="date"
        max={hoy}
        required={pideFecha}
        value={fecha}
        onChange={(e) => setFecha(e.target.value)}
        className={CLASES.campo}
      />
    </label>
  );
  const volver = (
    <button type="button" className={CLASES.secundario} disabled={pendiente} onClick={() => abrir(null)}>
      Volver
    </button>
  );

  if (modo === "archivo") {
    return (
      <div className="space-y-2">
        <label className="block">
          <span className={CLASES.etiqueta}>Archivo del comprobante</span>
          <input
            type="file"
            accept={ACEPTA}
            onChange={(e) => setArchivo(e.target.files?.[0] ?? null)}
            className="block w-full text-xs text-gris"
          />
        </label>
        <label className="block">
          <span className={CLASES.etiqueta}>Nota (opcional)</span>
          <input value={nota} maxLength={500} onChange={(e) => setNota(e.target.value)} className={CLASES.campo} />
        </label>
        {campoFecha}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={pendiente}
            className={CLASES.primario}
            onClick={() =>
              !archivo ? avisar("Elige el archivo.") : faltaFecha() ? avisar(faltaFecha()) : ejecutar(() => subir(archivo))
            }
          >
            Adjuntar
          </button>
          {volver}
        </div>
        <MensajesAccion pendiente={pendiente} error={error} />
      </div>
    );
  }

  if (modo === "banco") {
    return (
      <div className="space-y-2">
        <label className="block">
          <span className={CLASES.etiqueta}>Qué viste en tu banco (monto, hora, banco)</span>
          <textarea
            rows={2}
            maxLength={500}
            value={nota}
            onChange={(e) => setNota(e.target.value)}
            className={CLASES.campo}
          />
        </label>
        {campoFecha}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={pendiente}
            className={CLASES.primario}
            onClick={() =>
              nota.trim().length < 5
                ? avisar("Escribe qué viste (5 caracteres o más).")
                : faltaFecha()
                  ? avisar(faltaFecha())
                  : ejecutar(() => loViEnMiBancoAction({ pagoId, pedidoId, nota, fechaTransferencia: fecha || null }))
            }
          >
            Registrar
          </button>
          {volver}
        </div>
        <MensajesAccion pendiente={pendiente} error={error} />
      </div>
    );
  }

  return (
    <div className="flex flex-wrap gap-2">
      <button type="button" className={CLASES.secundario} onClick={() => abrir("archivo")}>
        Adjuntar comprobante de WhatsApp
      </button>
      <button type="button" className={CLASES.secundario} onClick={() => abrir("banco")}>
        Lo vi en mi banco
      </button>
    </div>
  );
}
