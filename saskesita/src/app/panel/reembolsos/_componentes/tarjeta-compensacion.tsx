import Link from "next/link";
import type { ReactNode } from "react";
import { fechaHoraPanel, whatsappDe, type Semaforo } from "@/lib/comprobantes/revision";
import type { FilaCompensacion } from "@/lib/datos/reembolsos-admin";
import { pesos } from "@/lib/formato";
import {
  ETIQUETA_CAUSA,
  ETIQUETA_ESTADO_COMPENSACION,
  ETIQUETA_OPCION,
  titularCoincide,
} from "@/lib/reembolsos/presentacion";

const MEDIO_REGISTRO: Record<string, string> = {
  whatsapp: "WhatsApp",
  correo: "correo",
  chat: "mensaje en la tienda web",
};

/**
 * P6 (diseño 17.6): «(lo registró la tienda por …)», con el medio de la constancia. `elegido_por` es
 * `tienda_whatsapp` con WhatsApp, con correo y con mensaje (0049:3294), así que el «(registrado por WhatsApp)»
 * de antes salía mal con correo.
 */
export function quienRegistro(fila: Pick<FilaCompensacion, "elegido_por" | "medio_constancia">): string {
  if (fila.elegido_por !== "tienda_whatsapp") return "";
  const medio = fila.medio_constancia ? (MEDIO_REGISTRO[fila.medio_constancia] ?? fila.medio_constancia) : null;
  return medio ? ` (lo registró la tienda por ${medio})` : " (lo registró la tienda)";
}

/** Borde del semáforo y su texto; el texto lo lee también el lector de pantalla. */
export const SEMAFORO: Record<Semaforo, { borde: string; texto: string | null }> = {
  normal: { borde: "border-linea", texto: null },
  ambar: { borde: "border-dorado", texto: "Atención: ya lleva varios días" },
  rojo: { borde: "border-rojo", texto: "Pasó el plazo" },
};

// #9a4a4a y no text-rojo: AA también sobre #fbedec (preflight, sección A).
export const TEXTO_SEMAFORO: Record<Semaforo, string> = {
  normal: "",
  ambar: "text-dorado-osc",
  rojo: "text-[#9a4a4a]",
};

function Dato({ etiqueta, children }: { etiqueta: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-xs uppercase tracking-wider text-gris">{etiqueta}</dt>
      <dd className="text-sm text-tinta">{children}</dd>
    </>
  );
}

/** Una compensación (spec §8.2). La CLABE completa nunca está aquí: solo sus últimos 4 dígitos. */
export function TarjetaCompensacion({
  fila,
  semaforo = "normal",
  children,
}: {
  fila: FilaCompensacion;
  semaforo?: Semaforo;
  children?: ReactNode;
}) {
  const wa = whatsappDe(fila.pedido.telefono);
  const s = SEMAFORO[semaforo];
  const base = fila.monto_de_pago + fila.monto_de_saldo;
  return (
    <article
      aria-labelledby={`comp-${fila.id}`}
      data-semaforo={semaforo}
      className={`rounded-md border bg-white p-5 ${s.borde}`}
    >
      <header className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h3 id={`comp-${fila.id}`} className="font-serif text-lg text-tinta">
          <Link href={`/panel/pedidos/${fila.pedido.id}`} className="hover:text-rosa-vivo">
            Pedido #{fila.pedido.numero}
          </Link>
        </h3>
        <span className="text-xs text-gris">{ETIQUETA_ESTADO_COMPENSACION[fila.estado]}</span>
      </header>
      {s.texto ? <p className={`mb-3 text-xs ${TEXTO_SEMAFORO[semaforo]}`}>{s.texto}</p> : null}
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
        <Dato etiqueta="Motivo">{ETIQUETA_CAUSA[fila.causa]}</Dato>
        <Dato etiqueta="Clienta">
          {fila.pedido.nombre ?? "Sin nombre"} · {fila.pedido.email}
          {fila.pedido.telefono ? ` · ${fila.pedido.telefono}` : ""}
          {wa ? (
            <>
              {" · "}
              <a href={wa} target="_blank" rel="noopener noreferrer" className="text-rosa-osc underline">
                WhatsApp
              </a>
            </>
          ) : null}
        </Dato>
        <Dato etiqueta="Monto">
          {pesos(base)}
          {fila.monto_de_saldo > 0 ? ` (${pesos(fila.monto_de_saldo)} fue saldo a favor)` : ""}
          {fila.monto_bonificacion > 0 ? ` · bonificación ${pesos(fila.monto_bonificacion)}` : ""}
          {fila.bono_pct > 0 ? ` · bono ${fila.bono_pct} % si elige saldo a favor` : ""}
        </Dato>
        {fila.opcion_elegida ? (
          <Dato etiqueta="Eligió">
            {ETIQUETA_OPCION[fila.opcion_elegida]}
            {fila.elegido_en ? ` el ${fechaHoraPanel(fila.elegido_en)}` : ""}
            {quienRegistro(fila)}
          </Dato>
        ) : (
          <Dato etiqueta="Puede elegir">{fila.opciones.map((o) => ETIQUETA_OPCION[o]).join(" · ")}</Dato>
        )}
        {fila.monto_transferir !== null ? <Dato etiqueta="A transferir">{pesos(fila.monto_transferir)}</Dato> : null}
        {fila.monto_credito !== null ? <Dato etiqueta="Saldo a favor">{pesos(fila.monto_credito)}</Dato> : null}
        {fila.cuenta ? (
          <Dato etiqueta="Cuenta">
            CLABE terminada en {fila.cuenta.clabe_ultimos4 ?? "····"} · {fila.cuenta.banco ?? "banco sin dato"} ·
            titular {fila.cuenta.titular ?? "sin dato"}
            {titularCoincide(fila.cuenta.titular, fila.pedido.nombre) ? (
              <span className="ml-1 text-verde-osc">(coincide con el pedido)</span>
            ) : (
              <span className="ml-1 text-dorado-osc">(no coincide con «{fila.pedido.nombre ?? "sin nombre"}»)</span>
            )}
          </Dato>
        ) : null}
        {fila.disponible_desde && fila.estado === "por_transferir" ? (
          <Dato etiqueta="Se puede transferir desde">{fechaHoraPanel(fila.disponible_desde)}</Dato>
        ) : null}
        {fila.transferir_antes_de ? (
          <Dato etiqueta="Transferir antes del">{fechaHoraPanel(fila.transferir_antes_de)}</Dato>
        ) : null}
        {fila.transferido_en ? (
          <Dato
            etiqueta={
              fila.medio_devolucion === "efectivo"
                ? "Entregado en efectivo"
                : fila.medio_devolucion === "mercadopago"
                  ? "Devuelto por Mercado Pago"
                  : "Transferido"
            }
          >
            {fechaHoraPanel(fila.transferido_en)}
            {fila.referencia ? ` · referencia ${fila.referencia}` : ""}
            {fila.punto_entrega ? ` · ${fila.punto_entrega}` : ""}
            {fila.tiene_comprobante ? " · con comprobante" : ""}
          </Dato>
        ) : null}
        {fila.reclamado_en ? <Dato etiqueta="Reclamó el">{fechaHoraPanel(fila.reclamado_en)}</Dato> : null}
        {fila.nota ? <Dato etiqueta="Nota">{fila.nota}</Dato> : null}
      </dl>
      {children ? <div className="mt-4 border-t border-linea pt-4">{children}</div> : null}
    </article>
  );
}
