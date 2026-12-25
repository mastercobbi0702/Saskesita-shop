"use client";

import { useId, useState, type ChangeEvent } from "react";
import { CLASES, MensajesAccion, useAccionPanel } from "@/app/panel/_componentes/accion-panel";
import { PUNTOS_ENTREGA_ACAPULCO } from "@/lib/constantes";
import { corregirEnvioAction } from "@/lib/datos/acciones-enlaces-panel";
import { mensajeEntregaPanel, revisarEntrega, type DatosEntrega } from "@/lib/panel/correccion-envio";
import type { DireccionSnapshot, MetodoPago } from "@/types/database";

/** Los campos de texto, en orden (el punto de entrega va aparte: solo en contra entrega). */
const CAMPOS: {
  clave: Exclude<keyof DatosEntrega, "punto_entrega">;
  etiqueta: string;
  tipo?: "text" | "tel";
  modo?: "numeric" | "tel";
}[] = [
  { clave: "nombre_destinatario", etiqueta: "Nombre de quien recibe" },
  { clave: "calle", etiqueta: "Calle y número" },
  { clave: "ciudad", etiqueta: "Ciudad" },
  { clave: "estado", etiqueta: "Estado" },
  { clave: "cp", etiqueta: "Código postal", modo: "numeric" },
  { clave: "telefono", etiqueta: "Teléfono (WhatsApp)", tipo: "tel", modo: "tel" },
];

/**
 * «Corregir» en «Dirección de envío» (Parte 2, 0052). La página solo lo pinta para la administradora y
 * mientras el pedido no sale (`entregaEditable`); la BD lo vuelve a exigir. Revisa antes lo mismo que la
 * BD (con el método de pago del pedido) y, al guardar, la página se recarga (useAccionPanel).
 */
export function CorregirEnvio({
  pedidoId,
  direccion,
  telefono,
  metodoPago,
}: {
  pedidoId: string;
  direccion: DireccionSnapshot | null;
  telefono: string | null;
  metodoPago: MetodoPago | null;
}) {
  const id = useId();
  const { pendiente, error, ejecutar, avisar } = useAccionPanel();
  const contraEntrega = metodoPago === "contra_entrega";
  const inicial = (): DatosEntrega => ({
    nombre_destinatario: direccion?.nombre_destinatario ?? "",
    calle: direccion?.calle ?? "",
    ciudad: direccion?.ciudad ?? "",
    estado: direccion?.estado ?? "",
    cp: direccion?.cp ?? "",
    telefono: direccion?.telefono ?? telefono ?? "",
    punto_entrega: direccion?.punto_entrega ?? "",
  });
  const [abierto, setAbierto] = useState(false);
  const [datos, setDatos] = useState<DatosEntrega>(inicial);
  const [motivo, setMotivo] = useState("");
  const cambiar = (clave: keyof DatosEntrega) => (e: ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setDatos((d) => ({ ...d, [clave]: e.target.value }));

  if (!abierto) {
    return (
      <div className="mt-4">
        <button type="button" className={CLASES.secundario} onClick={() => setAbierto(true)}>
          Corregir
        </button>
      </div>
    );
  }

  return (
    <div className="mt-4 space-y-2 border-t border-linea pt-4 text-sm">
      {CAMPOS.map((c) => (
        <div key={c.clave}>
          <label htmlFor={`${id}-${c.clave}`} className={CLASES.etiqueta}>
            {c.etiqueta}
          </label>
          <input
            id={`${id}-${c.clave}`}
            type={c.tipo ?? "text"}
            inputMode={c.modo}
            className={CLASES.campo}
            value={datos[c.clave]}
            onChange={cambiar(c.clave)}
          />
        </div>
      ))}
      {contraEntrega ? (
        <div>
          <label htmlFor={`${id}-punto`} className={CLASES.etiqueta}>
            Punto de entrega
          </label>
          <select
            id={`${id}-punto`}
            className={CLASES.campo}
            value={datos.punto_entrega}
            onChange={cambiar("punto_entrega")}
          >
            <option value="">Elige un punto</option>
            {PUNTOS_ENTREGA_ACAPULCO.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      <div>
        <label htmlFor={`${id}-motivo`} className={CLASES.etiqueta}>
          Motivo de la corrección
        </label>
        <input
          id={`${id}-motivo`}
          className={CLASES.campo}
          value={motivo}
          onChange={(e) => setMotivo(e.target.value)}
        />
      </div>
      <p className="text-xs text-gris">
        La clienta recibe un correo con los datos nuevos. El costo de envío y el total no cambian.
      </p>
      <div className="flex gap-2">
        <button
          type="button"
          disabled={pendiente}
          className={CLASES.primario}
          onClick={() => {
            const r = revisarEntrega(datos, motivo, contraEntrega);
            if (!r.ok) {
              avisar(mensajeEntregaPanel(r.codigo));
              return;
            }
            ejecutar(() => corregirEnvioAction(pedidoId, datos, motivo));
          }}
        >
          Guardar datos de entrega
        </button>
        <button
          type="button"
          disabled={pendiente}
          className={CLASES.secundario}
          onClick={() => {
            setDatos(inicial());
            setMotivo("");
            avisar(null);
            setAbierto(false);
          }}
        >
          Volver
        </button>
      </div>
      <MensajesAccion pendiente={pendiente} error={error} />
    </div>
  );
}
