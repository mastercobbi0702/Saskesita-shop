"use client";

import { useId, useState } from "react";
import { CLASES, MensajesAccion, useAccionPanel } from "@/app/panel/_componentes/accion-panel";
import { fechaHoraPanel } from "@/lib/comprobantes/revision";
import { darPlazoNuevoPreventaAction, type ResultadoPlazoNuevo } from "@/lib/datos/acciones-preventa";
import { pesos } from "@/lib/formato";

type Causa = "falla_nuestra" | "fuerza_mayor";

const CAUSAS: { valor: Causa; etiqueta: string }[] = [
  { valor: "falla_nuestra", etiqueta: "Falla nuestra" },
  { valor: "fuerza_mayor", etiqueta: "Caso fortuito o fuerza mayor" },
];

const LISTO = "Listo: si la pieza seguía en la tienda tiene plazo nuevo; si no, le ofrecimos devolverle lo que adelantó.";

/** Lo que se anuncia tras la recarga, según lo que respondió `dar_plazo_nuevo_preventa`. */
/** B6 T10 (8): el motivo de `dar_plazo_nuevo_preventa` con «devuelto», dicho para el panel. */
const POR_QUE_DEVUELTO: Record<NonNullable<ResultadoPlazoNuevo["motivo"]>, string> = {
  sin_pieza: "La pieza ya no estaba",
  saldo_registrado: "Su saldo ya estaba registrado con «Registrar el pago y compensar»",
  recibido_devuelto: "Lo que llegó de su saldo ya se le había devuelto",
  sin_reversa: "No se pudo reabrir su plazo",
};

function avisoDe(r: { ok: boolean; datos?: Partial<ResultadoPlazoNuevo> }): string {
  const d = r.datos;
  if (d?.ya_aplicado) return "Ya se le había ofrecido devolverle lo que adelantó: no cambió nada.";
  if (d?.resultado === "sin_cambio") {
    return "Su plazo ya terminaba después del plazo nuevo: no se cambió nada ni se le avisó.";
  }
  if (d?.resultado === "devuelto") {
    const monto = Number(d.monto ?? 0);
    // B6 T10 (8): por qué no se revirtió la pena (la BD lo dice; «la pieza ya no estaba» solo si lo revisó).
    const porque = POR_QUE_DEVUELTO[d.motivo ?? (d.sin_pieza === false ? "sin_reversa" : "sin_pieza")];
    // Con todo lo adelantado ya devuelto u ofrecido: la BD no crea compensación ni aviso.
    if (monto <= 0) {
      return `${porque} y no quedaba nada por devolverle (lo que adelantó ya se le había devuelto u ofrecido): no se le mandó correo.`;
    }
    // B5-bis T16 (1): la compensación «no_liquidado» por lo adelantado.
    return `${porque}: no se aplica la pena y se le ofreció devolverle ${pesos(monto)} de lo que adelantó. Se le avisó por correo para que elija reembolso o saldo a favor.`;
  }
  // B5-bis T16 (1): hasta qué fecha (vence_en) y, si se revirtió la pena, que la pieza se volvió a apartar.
  if (d?.resultado === "plazo_nuevo" && d.vence_en) {
    const hasta = `plazo nuevo hasta el ${fechaHoraPanel(d.vence_en)} y se le avisó por correo.`;
    return d.revertida ? `Listo: se revirtió la pena y se le volvió a apartar la pieza. Tiene ${hasta}` : `Listo: tiene ${hasta}`;
  }
  return LISTO;
}

/**
 * B5 T8 (B/PV-06; T&C 6.9, viñeta «No aplicamos esta pena…», y aviso 4 «Siempre»): «Dar plazo
 * nuevo y avisarle». Solo la administradora; va fuera de `PreventaPedido`, que oculta sus acciones
 * con el pedido cancelado (la pena ya aplicada lo deja así). `conPena`: la preventa ya se canceló
 * por no liquidar; la BD revierte la pena si la pieza sigue o le ofrece devolver lo adelantado.
 */
export function PlazoNuevoPreventa({
  pedidoId,
  esAdministradora,
  conPena,
}: {
  pedidoId: string;
  esAdministradora: boolean;
  conPena: boolean;
}) {
  const id = useId();
  const { pendiente, error, ejecutar, avisar } = useAccionPanel();
  const [causa, setCausa] = useState<Causa>("falla_nuestra");
  const [nota, setNota] = useState("");
  if (!esAdministradora) return null;

  const campo = (sufijo: string) => `${id}-${sufijo}`;

  function dar() {
    const limpia = nota.trim();
    // Como char_length de la BD: cuenta caracteres, no unidades UTF-16.
    if ([...limpia].length < 5) {
      avisar("Escribe qué pasó (mínimo 5 letras): queda en la bitácora.");
      return;
    }
    ejecutar(
      () => darPlazoNuevoPreventaAction({ pedidoId, causa, nota: limpia }),
      {
        texto: conPena
          ? "Se revierte la pena: si la pieza sigue en la tienda, se le vuelve a apartar y tiene un plazo nuevo de 7 días, más 3 de gracia; si no, le ofrecemos devolverle todo lo que adelantó. Se le avisa por correo y queda en la bitácora con tu nota."
          : "Se le da un plazo nuevo de 7 días, más 3 de gracia, y se le avisa por correo. Queda en la bitácora con tu nota.",
        boton: "Sí, dar plazo nuevo",
      },
      avisoDe,
    );
  }

  return (
    <section id="plazo-nuevo" aria-labelledby={campo("titulo")} className="rounded-md border border-linea bg-white p-6">
      <h2 id={campo("titulo")} className="mb-4 font-serif text-lg text-tinta">
        Plazo nuevo para pagar el saldo
      </h2>
      <p className="mb-3 text-sm text-gris">
        Úsalo solo si la clienta no pudo pagar ni cancelar por una falla nuestra (por ejemplo, el sitio no le dejó
        subir su comprobante) o por caso fortuito o fuerza mayor (cláusula 6.9). No se aplica la pena: tiene 7 días
        desde hoy, más 3 de gracia, y le avisamos por correo. Si la pena ya se aplicó y la pieza ya no está, le
        ofrecemos devolverle todo lo que adelantó.
      </p>
      {conPena ? (
        <p className="mb-3 text-xs text-gris">
          Su preventa ya se canceló por no liquidar a tiempo: si la pieza sigue en la tienda, se revierte la pena y se
          le vuelve a apartar.
        </p>
      ) : null}
      <fieldset className="mb-3">
        <legend className={CLASES.etiqueta}>¿Por qué no pudo pagar ni cancelar?</legend>
        <div className="flex flex-wrap gap-4">
          {CAUSAS.map((c) => (
            <label key={c.valor} className="inline-flex items-center gap-2 text-sm text-tinta">
              <input
                type="radio"
                name={campo("causa")}
                value={c.valor}
                checked={causa === c.valor}
                onChange={() => setCausa(c.valor)}
              />
              {c.etiqueta}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="mb-3">
        <label htmlFor={campo("nota")} className={CLASES.etiqueta}>
          ¿Qué pasó? (queda en la bitácora)
        </label>
        <textarea
          id={campo("nota")}
          rows={3}
          maxLength={500}
          className={CLASES.campo}
          value={nota}
          onChange={(e) => setNota(e.target.value)}
        />
      </div>
      <button type="button" disabled={pendiente} className={CLASES.primario} onClick={dar}>
        Dar plazo nuevo y avisarle
      </button>
      <MensajesAccion pendiente={pendiente} error={error} />
    </section>
  );
}
