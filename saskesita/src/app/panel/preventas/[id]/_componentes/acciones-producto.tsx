"use client";

import { useState, useTransition } from "react";
import { CLASES, MensajesAccion, useAccionPanel } from "@/app/panel/_componentes/accion-panel";
import { pedirConfirmacion } from "@/app/panel/_componentes/confirmacion";
import { hoyEnTienda } from "@/lib/checkout/entrega";
import {
  cambiarFechaEstimadaAction,
  cancelarPreventaProductoAction,
  cerrarPreventaAhoraAction,
  pasarAExistenciaAction,
  registrarLlegadaProductoAction,
  saltarEnFilaAction,
  vistaPreviaLlegadaAction,
  type ResultadoLlegada,
} from "@/lib/datos/acciones-preventa";
import { conFallo } from "@/lib/errores/codigos";
import { puedeCerrarAhora, type EstadoPanel } from "@/lib/preventas/estado";

/** Objetivo táctil de 44 px (WCAG 2.2 AA) sobre las clases de 3i. */
const TACTIL = "min-h-[44px]";

/** Lo que responde `cancelarPreventaProductoAction`: lo cancelado y lo que sigue pendiente. */
type InformeCancelacion = {
  cancelados: number;
  revisar_primero: string[];
  errores: { numero: string; error: string }[];
};

/** Qué le toca a cada pedido en el reparto (spec preventas §3). */
const PASO_REPARTO: Record<ResultadoLlegada["reparto"][number]["estado"], string> = {
  guardadas: "se le guardan; aún le faltan",
  completa: "completa",
  lista: "completa · le avisamos «¡Llegó!»",
};

/**
 * «Registrar llegada» por producto (spec §3 y §6; administradora y auxiliar): pide
 * cuántas piezas llegaron, enseña la vista previa del reparto (el mismo cálculo que
 * el real, sin dejar cambios) y confirma. Con piezas disponibles, «Repartir» = 0 nuevas.
 */
export function RegistrarLlegada({
  variantes,
}: {
  variantes: { id: string; descripcion: string | null; disponible: number }[];
}) {
  const { pendiente, error, ejecutar, avisar } = useAccionPanel();
  const [calculando, iniciar] = useTransition();
  const [varianteId, setVarianteId] = useState(variantes[0]?.id ?? "");
  const [piezas, setPiezas] = useState("");
  const [nota, setNota] = useState("");
  const [previa, setPrevia] = useState<ResultadoLlegada | null>(null);
  const disponible = variantes.find((v) => v.id === varianteId)?.disponible ?? 0;

  function verReparto(n: number) {
    avisar(null);
    setPrevia(null);
    iniciar(async () => {
      // conFallo, como useAccionPanel: un origen ajeno o una red caída no deben mandar el panel al error.tsx.
      const r = await conFallo(vistaPreviaLlegadaAction({ varianteId, piezas: n }));
      if (r.ok) setPrevia(r.datos);
      else avisar(r.error);
    });
  }

  return (
    <section aria-labelledby="titulo-llegada" className="rounded-md border border-linea bg-white p-5">
      <h2 id="titulo-llegada" className={CLASES.titulo}>
        Registrar llegada
      </h2>
      <div className="grid gap-3 sm:grid-cols-3">
        {variantes.length > 1 ? (
          <div>
            <label htmlFor="llegada-variante" className={CLASES.etiqueta}>
              Variante
            </label>
            <select
              id="llegada-variante"
              value={varianteId}
              onChange={(e) => {
                setVarianteId(e.target.value);
                setPrevia(null);
              }}
              disabled={pendiente}
              className={`${CLASES.campo} ${TACTIL}`}
            >
              {variantes.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.descripcion ?? "Única"}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        <div>
          <label htmlFor="llegada-piezas" className={CLASES.etiqueta}>
            Piezas que llegaron
          </label>
          <input
            id="llegada-piezas"
            type="number"
            min="1"
            max="999"
            step="1"
            inputMode="numeric"
            value={piezas}
            onChange={(e) => {
              setPiezas(e.target.value);
              setPrevia(null);
            }}
            disabled={pendiente}
            className={`${CLASES.campo} ${TACTIL}`}
          />
        </div>
        <div>
          <label htmlFor="llegada-nota" className={CLASES.etiqueta}>
            Nota (opcional)
          </label>
          <input
            id="llegada-nota"
            type="text"
            maxLength={200}
            value={nota}
            onChange={(e) => setNota(e.target.value)}
            disabled={pendiente}
            className={`${CLASES.campo} ${TACTIL}`}
          />
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          className={`${CLASES.secundario} ${TACTIL}`}
          disabled={pendiente || calculando || !(Number(piezas) >= 1)}
          onClick={() => verReparto(Math.trunc(Number(piezas)))}
        >
          {calculando ? "Calculando…" : "Ver reparto"}
        </button>
        {disponible > 0 ? (
          <button
            type="button"
            className={`${CLASES.secundario} ${TACTIL}`}
            disabled={pendiente || calculando}
            onClick={() => {
              setPiezas("0");
              verReparto(0);
            }}
          >
            Repartir las {disponible} disponibles
          </button>
        ) : null}
      </div>

      {/* WCAG 4.1.3: la región viva existe siempre, así el lector anuncia la vista previa cuando aparece. */}
      <div aria-live="polite">
        {previa ? (
          <section
            aria-label="Vista previa del reparto"
            className="mt-4 rounded-[10px] border border-dorado bg-[#fdf6ea] p-4 text-sm text-tinta"
          >
            {previa.reparto.length === 0 ? (
              <p>Nadie con el anticipo verificado espera esta pieza: quedan {previa.disponible} disponible(s).</p>
            ) : (
              <ol className="list-decimal space-y-1 pl-5">
                {previa.reparto.map((x) => (
                  <li key={x.item_id}>
                    Pedido {x.numero}: {x.piezas} pieza(s), {PASO_REPARTO[x.estado]}
                  </li>
                ))}
              </ol>
            )}
            {previa.revisar_primero.length > 0 ? (
              <p className="mt-2">
                Revísalos primero (comprobante en revisión; todavía sin lugar en la fila): {previa.revisar_primero.join(", ")}.
              </p>
            ) : null}
            {previa.reparto.length > 0 && previa.disponible > 0 ? (
              <p className="mt-2">Sobran {previa.disponible} pieza(s): quedan como existencia.</p>
            ) : null}
            <button
              type="button"
              className={`${CLASES.primario} ${TACTIL} mt-3`}
              disabled={pendiente}
              onClick={() =>
                ejecutar(
                  () =>
                    registrarLlegadaProductoAction({
                      varianteId: previa.variante_id,
                      piezas: previa.piezas_llegaron,
                      nota,
                    }),
                  {
                    texto:
                      `Se registran ${previa.piezas_llegaron} pieza(s) y se reparten en el orden de compra entre ${previa.reparto.length} renglón(es). ` +
                      `A ${previa.reparto.filter((x) => x.estado === "lista").length} pedido(s) que quedan completos les llega el aviso «¡Llegó!».`,
                    boton: "Sí, registrar la llegada",
                  },
                )
              }
            >
              Confirmar llegada
            </button>
          </section>
        ) : null}
      </div>
      <MensajesAccion pendiente={pendiente || calculando} error={error} />
    </section>
  );
}

/**
 * Acciones del producto (spec §4–§6; solo administradora): cambiar la fecha, cerrar
 * ahora, pasar a existencia y cancelar por el proveedor escribiendo el nombre.
 */
export function AccionesProducto({
  producto,
}: {
  producto: {
    producto_id: string;
    nombre: string;
    estado: EstadoPanel;
    fecha_estimada: string | null;
    cierre_en: string | null;
    abiertos: number;
    disponible: number;
  };
}) {
  const { pendiente, error, ejecutar, avisar } = useAccionPanel();
  const [cancelando, iniciarCancelacion] = useTransition();
  const [informe, setInforme] = useState<InformeCancelacion | null>(null);
  const [fecha, setFecha] = useState(producto.fecha_estimada ?? "");
  const [notaFecha, setNotaFecha] = useState("");
  const [motivo, setMotivo] = useState("");
  const manana = new Date(Date.parse(`${hoyEnTienda()}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const vigente = producto.estado !== "cancelada" && producto.estado !== "terminada";
  // No depende del estado derivado: «llegando» gana a «abierta» y a «cupo lleno», y con llegadas la tienda sigue apartando.
  const puedeCerrar = puedeCerrarAhora(producto, new Date());

  /**
   * «Cancelar por el proveedor» NO pasa por `ejecutar`: este recarga la página en cuanto la acción sale
   * bien, y `cancelar_preventa_producto` responde ok aunque haya pedidos que revisar (comprobante en
   * revisión; no se tocaron) o que fallaron (siguen en la fila sin aviso). Con algo pendiente se
   * muestra la lista y la dueña recarga cuando la leyó (spec §5: «revísalos primero»).
   * Por eso la confirmación (con el nombre escrito) va aquí dentro y no como segundo argumento de `ejecutar`.
   */
  async function cancelarATodas() {
    const ok = await pedirConfirmacion({
      titulo: `¿Cancelar la preventa «${producto.nombre}»?`,
      texto:
        `El proveedor canceló. Se cancelan las ${producto.abiertos} pieza(s) abiertas y a cada clienta con el anticipo verificado le llega su opción de compensación. ` +
        "Los pedidos con un comprobante en revisión se quedan fuera hasta que lo revises. El producto deja de mostrarse en la tienda web.",
      escribir: producto.nombre,
      boton: "Cancelar preventa",
    });
    if (!ok) return;
    avisar(null);
    setInforme(null);
    iniciarCancelacion(async () => {
      // conFallo: si la red se cae con la cancelación ya confirmada, la dueña ve el aviso en vez del error.tsx y recarga.
      const r = await conFallo(cancelarPreventaProductoAction({ productoId: producto.producto_id, nota: motivo }));
      if (!r.ok) {
        avisar(r.error);
        return;
      }
      if (r.datos.revisar_primero.length === 0 && r.datos.errores.length === 0) {
        window.location.reload(); // recarga DURA (bug vercel/next.js#86055), como useAccionPanel
        return;
      }
      setInforme(r.datos);
    });
  }

  return (
    <section aria-labelledby="titulo-acciones" className="space-y-5 rounded-md border border-linea bg-white p-5">
      <h2 id="titulo-acciones" className={CLASES.titulo}>
        Acciones del producto
      </h2>

      {vigente ? (
        <div>
          <label htmlFor="nueva-fecha" className={CLASES.etiqueta}>
            Nueva fecha estimada de llegada
          </label>
          <div className="flex flex-wrap gap-2">
            <input
              id="nueva-fecha"
              type="date"
              min={manana}
              value={fecha}
              onChange={(e) => setFecha(e.target.value)}
              disabled={pendiente}
              className={`${CLASES.campo} ${TACTIL} max-w-[12rem]`}
            />
            <input
              type="text"
              aria-label="Nota del cambio de fecha (opcional)"
              placeholder="Nota (opcional)"
              maxLength={200}
              value={notaFecha}
              onChange={(e) => setNotaFecha(e.target.value)}
              disabled={pendiente}
              className={`${CLASES.campo} ${TACTIL} max-w-xs`}
            />
            <button
              type="button"
              className={`${CLASES.secundario} ${TACTIL}`}
              disabled={pendiente || !fecha || fecha === producto.fecha_estimada}
              onClick={() =>
                ejecutar(
                  () => cambiarFechaEstimadaAction({ productoId: producto.producto_id, fecha, nota: notaFecha }),
                  "Se manda el correo «Nueva fecha estimada» a cada clienta con esta preventa abierta. Los 90 días siguen contando desde la fecha que vio al comprar. ¿Cambiar la fecha?",
                )
              }
            >
              Cambiar fecha y avisar
            </button>
          </div>
        </div>
      ) : null}

      {puedeCerrar ? (
        <button
          type="button"
          className={`${CLASES.secundario} ${TACTIL}`}
          disabled={pendiente}
          onClick={() =>
            ejecutar(
              () => cerrarPreventaAhoraAction(producto.producto_id),
              "Desde este momento nadie más podrá apartar esta preventa. ¿Cerrarla ahora?",
            )
          }
        >
          Cerrar ahora
        </button>
      ) : null}

      {producto.abiertos === 0 ? (
        <div>
          {producto.disponible > 0 ? (
            <p className="mb-2 text-sm text-tinta">
              Sobran {producto.disponible} pieza(s) sin pedido: pásala a existencia para venderlas.
            </p>
          ) : null}
          <button
            type="button"
            className={`${CLASES.secundario} ${TACTIL}`}
            disabled={pendiente}
            onClick={() =>
              ejecutar(
                () => pasarAExistenciaAction(producto.producto_id),
                "El producto deja de ser preventa y sus piezas disponibles se venden de existencia. ¿Continuar?",
              )
            }
          >
            Pasar a existencia
          </button>
        </div>
      ) : null}

      {producto.estado !== "cancelada" || producto.abiertos > 0 ? (
        <div className="border-t border-linea pt-4">
          <h3 className="mb-2 text-sm font-semibold text-rojo">Cancelar por el proveedor</h3>
          <p className="mb-3 text-xs text-gris">
            Cancela la preventa a todas las clientas. Cada una con el anticipo verificado recibe su opción: reembolso o
            saldo a favor (con el 10 % extra si el bono está activo). Los pedidos con comprobante en revisión no se tocan:
            revísalos y vuelve a pulsar. El producto queda inactivo.
          </p>
          <label htmlFor="cancelar-motivo" className={CLASES.etiqueta}>
            Motivo (queda en la bitácora)
          </label>
          <input
            id="cancelar-motivo"
            type="text"
            maxLength={300}
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            disabled={pendiente}
            className={`${CLASES.campo} ${TACTIL} mb-3`}
          />
          <button
            type="button"
            className={`${CLASES.peligro} ${TACTIL} mt-3`}
            disabled={pendiente || cancelando || motivo.trim().length < 5}
            onClick={cancelarATodas}
          >
            Cancelar la preventa a todas
          </button>
          {/* WCAG 4.1.3: región viva siempre presente para que se anuncie «Revísalos primero». */}
          <div aria-live="polite">
            {informe ? (
              <section
                aria-label="Resultado de la cancelación"
                className="mt-3 rounded-[10px] border border-dorado bg-[#fdf6ea] p-4 text-sm text-tinta"
              >
                <p className="font-semibold">
                  Se canceló en {informe.cancelados} pedido(s). Todavía falta esto:
                </p>
                {informe.revisar_primero.length > 0 ? (
                  <p className="mt-2">
                    Revísalos primero (comprobante en revisión; no se tocaron): {informe.revisar_primero.join(", ")}. Cuando los
                    hayas revisado, vuelve a pulsar «Cancelar la preventa a todas».
                  </p>
                ) : null}
                {informe.errores.length > 0 ? (
                  <div className="mt-2">
                    <p>No se pudieron cancelar (siguen en la fila; vuelve a pulsar el botón o avisa si se repite):</p>
                    <ul className="list-disc pl-5">
                      {informe.errores.map((x) => (
                        <li key={x.numero}>
                          {x.numero}: {x.error}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                <button
                  type="button"
                  className={`${CLASES.secundario} ${TACTIL} mt-3`}
                  onClick={() => window.location.reload()}
                >
                  Entendido, recargar
                </button>
              </section>
            ) : null}
          </div>
        </div>
      ) : null}

      <MensajesAccion pendiente={pendiente || cancelando} error={error} />
    </section>
  );
}

/** «Saltar» en la fila (D6; solo administradora): conserva su lugar para la próxima llegada. */
export function SaltarEnFila({ itemId, numero }: { itemId: string; numero: string }) {
  const { pendiente, error, ejecutar } = useAccionPanel();
  const [motivo, setMotivo] = useState("");
  return (
    <details>
      <summary className={`${TACTIL} inline-flex cursor-pointer items-center text-xs text-dorado-osc`}>Saltar</summary>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <input
          type="text"
          aria-label={`Motivo para saltar el pedido ${numero}`}
          maxLength={200}
          value={motivo}
          onChange={(e) => setMotivo(e.target.value)}
          disabled={pendiente}
          className={`${CLASES.campo} ${TACTIL} max-w-[14rem]`}
        />
        <button
          type="button"
          className={`${CLASES.secundario} ${TACTIL}`}
          disabled={pendiente || motivo.trim().length < 5}
          onClick={() =>
            ejecutar(
              () => saltarEnFilaAction({ itemId, motivo }),
              `¿Saltar el pedido ${numero}? Lo que tenga guardado pasa a la siguiente de la fila; conserva su lugar para la próxima llegada.`,
            )
          }
        >
          Saltar
        </button>
      </div>
      <MensajesAccion pendiente={pendiente} error={error} />
    </details>
  );
}
