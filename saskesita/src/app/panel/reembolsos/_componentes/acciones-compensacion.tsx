"use client";

import Link from "next/link";
import { Fragment, useRef, useState } from "react";
import { PUNTOS_ENTREGA_ACAPULCO } from "@/lib/constantes";
import {
  cancelarCompensacionAction,
  marcarEfectivoAction,
  marcarTransferidaAction,
  prepararComprobanteReembolsoAction,
  reabrirCompensacionAction,
  registrarEleccionAction,
} from "@/lib/datos/acciones-compensaciones";
import {
  ETIQUETA_OPCION,
  supuestoDeCausa,
  type OpcionCompensacion,
} from "@/lib/reembolsos/presentacion";
import { createClient } from "@/lib/supabase/client";
import { CLASES, MensajesAccion, useAccionPanel } from "../../_componentes/accion-panel";
import { useAhoraLocal } from "../../_componentes/ahora-local";

/**
 * Botones de una compensación en «Reembolsos y créditos» (spec §8.2; A.4, A.5).
 * Cada uno abre su formulario en un <details> y, si sale bien, recarga la página
 * (useAccionPanel, bug de Next #86055). La BD decide los permisos y los plazos.
 * maxLength: 120 en referencias y folios, 500 en notas y motivos (pendiente 3i n.º 3).
 */

type Ids = { compensacionId: string; pedidoId: string };

const RESUMEN = `${CLASES.secundario} inline-block cursor-pointer list-none`;

/**
 * B4-bis T17 (T&C 10.7): qué pasa al cambiar a saldo a favor, según cómo se le iba a pagar. En
 * efectivo no hay CLABE ni transferencia; por Mercado Pago no se guardó CLABE.
 */
const AYUDA_CAMBIO_A_SALDO: Record<"transferencia" | "efectivo" | "mercadopago", string> = {
  transferencia:
    "Mientras no le hayas transferido, la clienta puede cambiar su reembolso a saldo a favor (Términos, cláusula 10.7): se borra la CLABE y ya no se transfiere. De saldo a favor ya no se regresa a transferencia.",
  efectivo:
    "Mientras no se lo hayas entregado, la clienta puede cambiar su reembolso en efectivo a saldo a favor (Términos, cláusula 10.7): ya no se le entrega el efectivo. De saldo a favor ya no se regresa a efectivo.",
  mercadopago:
    "Mientras no se lo hayas devuelto por Mercado Pago, la clienta puede cambiar su reembolso a saldo a favor (Términos, cláusula 10.7): ya no se le devuelve por Mercado Pago. De saldo a favor ya no se regresa a Mercado Pago.",
};

export function RegistrarEleccion({
  compensacionId,
  pedidoId,
  opciones,
  telefono,
  reembolsoPor = "transferencia",
  cambioASaldo = false,
  medio = "transferencia",
}: Ids & {
  opciones: OpcionCompensacion[];
  telefono: string | null;
  /** D12: con "mercadopago" la BD devuelve por Mercado Pago y no guarda CLABE aunque llegue (3e). */
  reembolsoPor?: "transferencia" | "mercadopago";
  /** B4 T7 (T&C 10.7): en «Por transferir», la clienta pidió por WhatsApp cambiar a saldo a favor. */
  cambioASaldo?: boolean;
  /** B4-bis T17: cómo se le iba a pagar (medio_devolucion); en efectivo no hay CLABE ni transferencia. */
  medio?: "transferencia" | "efectivo" | "mercadopago";
}) {
  const { pendiente, error, ejecutar } = useAccionPanel();
  const [opcion, setOpcion] = useState<OpcionCompensacion>(opciones[0]);
  const porMercadoPago = reembolsoPor === "mercadopago";
  const [clabe, setClabe] = useState("");
  const [titular, setTitular] = useState("");
  const [banco, setBanco] = useState("");
  const [coincide, setCoincide] = useState(false);
  const [nota, setNota] = useState("");

  function enviar(e: React.FormEvent) {
    e.preventDefault();
    ejecutar(() =>
      registrarEleccionAction({
        compensacionId,
        pedidoId,
        opcion,
        clabe: porMercadoPago ? "" : clabe,
        titular: porMercadoPago ? "" : titular,
        banco: porMercadoPago ? "" : banco,
        telefonoCoincide: coincide,
        nota,
      }),
    );
  }

  return (
    <details>
      <summary className={RESUMEN}>
        {cambioASaldo ? "Cambiar a saldo a favor (lo pidió por WhatsApp)" : "Registrar lo que eligió por WhatsApp"}
      </summary>
      <form onSubmit={enviar} className="mt-3 space-y-3">
        {cambioASaldo ? (
          <p className="text-xs text-gris">{AYUDA_CAMBIO_A_SALDO[medio]}</p>
        ) : null}
        <label className="block">
          <span className={CLASES.etiqueta}>Lo que eligió</span>
          <select
            value={opcion}
            onChange={(e) => setOpcion(e.target.value as OpcionCompensacion)}
            className={CLASES.campo}
          >
            {opciones.map((o) => (
              <option key={o} value={o}>
                {ETIQUETA_OPCION[o]}
              </option>
            ))}
          </select>
        </label>
        {opcion === "reembolso" && porMercadoPago ? (
          <p className="text-xs text-gris">
            Pagó con Mercado Pago: se le devuelve por Mercado Pago, desde tu cuenta, y aquí no se guarda CLABE. Si Mercado
            Pago ya no deja devolverlo, la CLABE que te mandó la tienes en el chat (no la anotes aquí); cámbialo a
            transferencia al marcarlo.
          </p>
        ) : null}
        {opcion === "reembolso" && !porMercadoPago ? (
          <>
            <label className="block">
              <span className={CLASES.etiqueta}>CLABE (18 dígitos)</span>
              <input
                value={clabe}
                onChange={(e) => setClabe(e.target.value)}
                inputMode="numeric"
                autoComplete="off"
                maxLength={24}
                required
                className={`${CLASES.campo} font-mono`}
              />
            </label>
            <label className="block">
              <span className={CLASES.etiqueta}>Titular de la cuenta</span>
              <input
                value={titular}
                onChange={(e) => setTitular(e.target.value)}
                maxLength={120}
                required
                className={CLASES.campo}
              />
            </label>
            <label className="block">
              <span className={CLASES.etiqueta}>Banco</span>
              <input value={banco} onChange={(e) => setBanco(e.target.value)} maxLength={120} className={CLASES.campo} />
            </label>
            <p className="text-xs text-gris">Por WhatsApp, el reembolso se puede transferir 24 horas después.</p>
          </>
        ) : null}
        <label className="flex items-start gap-2 text-sm text-tinta">
          <input
            type="checkbox"
            checked={coincide}
            onChange={(e) => setCoincide(e.target.checked)}
            className="mt-1 h-4 w-4 accent-rosa-vivo"
          />
          <span>El mensaje vino del teléfono del pedido{telefono ? ` (${telefono})` : ""}</span>
        </label>
        <label className="block">
          <span className={CLASES.etiqueta}>Nota: qué te escribió y cuándo</span>
          <textarea
            value={nota}
            onChange={(e) => setNota(e.target.value)}
            rows={2}
            required
            minLength={5}
            maxLength={500}
            className={CLASES.campo}
          />
        </label>
        <button type="submit" disabled={pendiente} className={CLASES.primario}>
          Registrar elección
        </button>
        <MensajesAccion pendiente={pendiente} error={error} />
      </form>
    </details>
  );
}

export function MarcarTransferido({
  compensacionId,
  pedidoId,
  disponible,
  medioPropuesto = "transferencia",
  numero,
  puedeCambiarASaldo = false,
}: Ids & {
  disponible: boolean;
  /** D12: el medio guardado; con "mercadopago" se propone devolver desde la cuenta de Mercado Pago. */
  medioPropuesto?: "transferencia" | "mercadopago";
  numero: string;
  /** B4 T7 (T&C 10.7): mientras no se marque, la clienta puede cambiar a saldo a favor. */
  puedeCambiarASaldo?: boolean;
}) {
  const { pendiente, error, ejecutar } = useAccionPanel();
  const [medio, setMedio] = useState<"transferencia" | "mercadopago">(medioPropuesto);
  const [referencia, setReferencia] = useState("");
  const archivo = useRef<HTMLInputElement>(null);

  function enviar(e: React.FormEvent) {
    e.preventDefault();
    const f = archivo.current?.files?.[0] ?? null;
    ejecutar(async () => {
      let ruta: string | null = null;
      if (f) {
        const prep = await prepararComprobanteReembolsoAction({ compensacionId, mime: f.type, tamano: f.size });
        if (!prep.ok) return prep;
        const subida = await createClient()
          .storage.from("reembolsos")
          .uploadToSignedUrl(prep.datos.ruta, prep.datos.token, f, { contentType: f.type });
        if (subida.error) return { ok: false, error: "No se pudo subir el comprobante. Inténtalo de nuevo." };
        ruta = prep.datos.ruta;
      }
      return marcarTransferidaAction({ compensacionId, pedidoId, referencia, ruta, medio });
    }, {
      titulo: medio === "mercadopago" ? "¿Marcar como devuelto?" : "¿Marcar como transferido?",
      texto: `Se registra la referencia ${referencia.trim()} del pedido ${numero} y a la clienta le llega un correo con ella.`,
      boton: medio === "mercadopago" ? "Sí, ya lo devolví" : "Sí, ya transferí",
    });
  }

  return (
    <form onSubmit={enviar} className="space-y-3">
      {medioPropuesto === "mercadopago" ? (
        // Solo si pagó con Mercado Pago: se propone esa vía y se puede cambiar a transferencia.
        <label className="block">
          <span className={CLASES.etiqueta}>Cómo lo devolviste</span>
          <select
            value={medio}
            onChange={(e) => setMedio(e.target.value as "transferencia" | "mercadopago")}
            className={CLASES.campo}
          >
            <option value="mercadopago">Desde mi cuenta de Mercado Pago</option>
            <option value="transferencia">Transferencia a su CLABE</option>
          </select>
        </label>
      ) : null}
      {medio === "mercadopago" ? (
        <p className="text-xs text-gris">
          En tu cuenta de Mercado Pago busca el pago del pedido {numero} y devuélvelo; anota abajo el folio del pago.
        </p>
      ) : null}
      <label className="block">
        <span className={CLASES.etiqueta}>
          {medio === "mercadopago" ? "Folio del pago en Mercado Pago" : "Clave de rastreo o referencia"}
        </span>
        <input
          value={referencia}
          onChange={(e) => setReferencia(e.target.value)}
          required
          minLength={4}
          maxLength={120}
          className={`${CLASES.campo} font-mono`}
        />
      </label>
      <label className="block">
        <span className={CLASES.etiqueta}>Comprobante de la transferencia (opcional)</span>
        <input
          ref={archivo}
          type="file"
          accept="image/png,image/jpeg,image/webp,application/pdf"
          className="block w-full text-xs text-gris"
        />
      </label>
      <button type="submit" disabled={pendiente || !disponible} className={CLASES.aprobar}>
        {medio === "mercadopago" ? "Marcar devuelto" : "Marcar transferido"}
      </button>
      {!disponible ? (
        <p className="text-xs text-gris">Se eligió por WhatsApp: espera a la hora de «Se puede transferir desde».</p>
      ) : null}
      {puedeCambiarASaldo ? (
        <p className="text-xs text-gris">
          {medio === "mercadopago" ? "Márcalo en cuanto lo devuelvas" : "Márcalo en cuanto transfieras"}: mientras no lo
          marques, la clienta puede cambiar a saldo a favor.
        </p>
      ) : null}
      <MensajesAccion pendiente={pendiente} error={error} />
    </form>
  );
}

export function MarcarEfectivo({
  compensacionId,
  pedidoId,
  puedeCambiarASaldo = false,
}: Ids & {
  /** B4 T7 (T&C 10.7): mientras no se marque, la clienta puede cambiar a saldo a favor. */
  puedeCambiarASaldo?: boolean;
}) {
  const { pendiente, error, ejecutar } = useAccionPanel();
  const ahora = useAhoraLocal();
  const [entregadoEn, setEntregadoEn] = useState("");
  const [punto, setPunto] = useState<string>(PUNTOS_ENTREGA_ACAPULCO[0]);
  const [nota, setNota] = useState("");

  function enviar(e: React.FormEvent) {
    e.preventDefault();
    ejecutar(() =>
      marcarEfectivoAction({
        compensacionId,
        pedidoId,
        entregadoEn: new Date(entregadoEn).toISOString(),
        puntoEntrega: punto,
        nota,
      }),
    );
  }

  return (
    <form onSubmit={enviar} className="space-y-3">
      <label className="block">
        <span className={CLASES.etiqueta}>Fecha y hora en que le entregaste el efectivo</span>
        <input
          type="datetime-local"
          value={entregadoEn}
          max={ahora}
          onChange={(e) => setEntregadoEn(e.target.value)}
          required
          className={CLASES.campo}
        />
      </label>
      <label className="block">
        <span className={CLASES.etiqueta}>Punto de entrega</span>
        <select value={punto} onChange={(e) => setPunto(e.target.value)} className={CLASES.campo}>
          {PUNTOS_ENTREGA_ACAPULCO.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
      </label>
      <label className="block">
        <span className={CLASES.etiqueta}>Nota de la entrega</span>
        <textarea
          value={nota}
          onChange={(e) => setNota(e.target.value)}
          rows={2}
          required
          minLength={5}
          maxLength={500}
          className={CLASES.campo}
        />
      </label>
      <button type="submit" disabled={pendiente} className={CLASES.aprobar}>
        Marcar entregado en efectivo
      </button>
      {puedeCambiarASaldo ? (
        <p className="text-xs text-gris">
          Márcalo en cuanto se lo entregues: mientras no lo marques, la clienta puede cambiar a saldo a favor.
        </p>
      ) : null}
      <MensajesAccion pendiente={pendiente} error={error} />
    </form>
  );
}

function FormularioDeNota({
  titulo,
  etiqueta,
  boton,
  confirmar,
  ayuda,
  accion,
}: {
  titulo: string;
  etiqueta: string;
  boton: string;
  confirmar?: string;
  /** Cuándo usar este botón (B4 T7: «Reabrir» solo si el banco rechazó la transferencia). */
  ayuda?: string;
  accion: (nota: string) => Promise<{ ok: boolean; error?: string }>;
}) {
  const { pendiente, error, ejecutar } = useAccionPanel();
  const [nota, setNota] = useState("");
  return (
    <details>
      <summary className={RESUMEN}>{titulo}</summary>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ejecutar(() => accion(nota), confirmar);
        }}
        className="mt-3 space-y-3"
      >
        {ayuda ? <p className="text-xs text-gris">{ayuda}</p> : null}
        <label className="block">
          <span className={CLASES.etiqueta}>{etiqueta}</span>
          <textarea
            value={nota}
            onChange={(e) => setNota(e.target.value)}
            rows={2}
            required
            minLength={5}
            maxLength={500}
            className={CLASES.campo}
          />
        </label>
        <button type="submit" disabled={pendiente} className={CLASES.peligro}>
          {boton}
        </button>
        <MensajesAccion pendiente={pendiente} error={error} />
      </form>
    </details>
  );
}

export function Reabrir({ compensacionId, pedidoId }: Ids) {
  return (
    <FormularioDeNota
      titulo="Reabrir (rebotó)"
      etiqueta="Qué pasó con la transferencia"
      // B4 T7 (C/H4): a la clienta le llega «Tu banco rechazó la transferencia»; para cambiar a saldo a
      // favor está «Cambiar a saldo a favor», que no manda ese correo.
      ayuda="Solo si el banco rechazó la transferencia: a la clienta le llega un correo que dice que su banco la rechazó y vuelve a elegir."
      boton="Reabrir"
      confirmar="La compensación vuelve a esperar la elección de la clienta y se borra la CLABE. ¿Seguir?"
      accion={(motivo) => reabrirCompensacionAction({ compensacionId, pedidoId, motivo })}
    />
  );
}

export function CancelarCompensacion({ compensacionId, pedidoId }: Ids) {
  return (
    <FormularioDeNota
      titulo="Cancelar compensación"
      etiqueta="Por qué se cancela"
      boton="Cancelar compensación"
      confirmar="¿Cancelar esta compensación? El dinero vuelve a quedar por atender."
      accion={(nota) => cancelarCompensacionAction({ compensacionId, pedidoId, nota })}
    />
  );
}

/**
 * B4 T9 (C/H5; T&C 9.4, D8): la bonificación ya no cuelga de una compensación; es un pago aparte que se
 * registra en el detalle del pedido. Este enlace lleva allá con el supuesto preseleccionado según la
 * causa (si la causa no corresponde a ninguno, sin preseleccionar). Una bonificación no enlaza a otra.
 */
export function Bonificacion({ pedidoId, causa }: Ids & { causa: string }) {
  if (causa === "bonificacion") return null;
  const supuesto = supuestoDeCausa(causa);
  return (
    <Link
      href={`/panel/pedidos/${pedidoId}${supuesto ? `?supuesto=${supuesto}` : ""}#bonificacion`}
      className={`${CLASES.secundario} inline-block`}
    >
      Registrar bonificación
    </Link>
  );
}

/**
 * B5 T1 (D/H01; T&C 6.11 y 6.12): una propuesta de retraso ya no se descarta. «Si tu pieza llega
 * antes de que elijas, la oferta termina»: se registra la llegada en el pedido y la propuesta
 * termina sola (registrar_llegada la deja sin efecto con «ya llegó»). El aviso «¡Llegó!» sale cuando
 * llega toda la preventa del pedido (_paso_lista), no con cada renglón.
 */
export function RegistrarLlegadaPropuesta({
  pedidoId,
  productos,
}: {
  pedidoId: string;
  /** B5-bis T16 (5): los productos de sus renglones; vacío si no se pudieron leer (enlaza a la lista). */
  productos: { id: string; nombre: string }[];
}) {
  const destinos =
    productos.length > 0
      ? productos.map((p) => ({
          clave: p.id,
          href: `/panel/preventas/${p.id}`,
          rotulo: productos.length > 1 ? `Preventas (${p.nombre})` : "Preventas",
        }))
      : [{ clave: "lista", href: "/panel/preventas", rotulo: "Preventas" }];
  return (
    <div className="space-y-2">
      <p className="text-xs text-gris">
        ¿Ya llegó la pieza? Regístrala en el pedido: la propuesta termina sola y, cuando llega todo lo de
        preventa, la clienta recibe el aviso de llegada.
      </p>
      <Link href={`/panel/pedidos/${pedidoId}`} className={`${CLASES.secundario} inline-block`}>
        Registrar la llegada
      </Link>
      {/* B5-bis T16 (5): registrar_llegada de Preventas reparte en orden y deja la propuesta sin efecto. */}
      <p className="text-xs text-gris">
        Si llegaron piezas nuevas, regístralas en{" "}
        {destinos.map((d, i) => (
          <Fragment key={d.clave}>
            {i > 0 ? ", " : null}
            <Link href={d.href} className="text-dorado-osc underline">
              {d.rotulo}
            </Link>
          </Fragment>
        ))}
        ; se reparten en orden y la propuesta termina sola.
      </p>
    </div>
  );
}
