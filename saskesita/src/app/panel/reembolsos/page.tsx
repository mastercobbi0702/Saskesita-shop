import Link from "next/link";
import type { ReactNode } from "react";
import Paginacion from "@/components/ui/Paginacion";
import { requiereRol } from "@/lib/auth/roles";
import type { Carga } from "@/lib/datos/comprobantes-admin";
import { paginaSegura } from "@/lib/datos/paginacion";
import {
  cargarCompensaciones,
  cargarDevoluciones,
  cargarPorAtender,
  cargarSistemaAnterior,
  PESTANAS_REEMBOLSOS,
  pestanaReembolsosDe,
  POR_PAGINA_REEMBOLSOS,
  type FilaCompensacion,
  type FilaDevolucion,
  type FilaPorAtender,
  type PestanaCompensaciones,
  type PestanaReembolsos,
} from "@/lib/datos/reembolsos-admin";
import { leerInhabiles, type Inhabiles } from "@/lib/plazos/dias-habiles";
import { fechaHoraPanel } from "@/lib/comprobantes/revision";
import {
  opcionesDevolucion,
  puedeCambiarASaldo,
  puedeRechazarDevolucion,
  puedeTransferirYa,
  saleSolaEl,
  semaforoPropuesta,
  semaforoReembolso,
} from "@/lib/reembolsos/presentacion";
import { leerTopeDescuento } from "@/lib/config/fase3";
import { createClient } from "@/lib/supabase/server";
import { AvisoTrasRecarga } from "../_componentes/aviso-tras-recarga";
import { EncabezadoPanel } from "../_componentes/etiquetas";
import {
  Bonificacion,
  CancelarCompensacion,
  MarcarEfectivo,
  MarcarTransferido,
  Reabrir,
  RegistrarEleccion,
  RegistrarLlegadaPropuesta,
} from "./_componentes/acciones-compensacion";
import { ClabeRevelable } from "./_componentes/clabe-revelable";
import { TarjetaPorAtender } from "./_componentes/fila-por-atender";
import { ConfirmarPropuestas } from "./_componentes/propuestas-retraso";
import { ReembolsoFuera, RegistrarCompensacion } from "./_componentes/registrar-compensacion";
import {
  GuiaReposicion,
  MarcarEnviada,
  MarcarRecibida,
  RechazarDevolucion,
  RecibirConDescuento,
  ReponerPieza,
} from "./_componentes/acciones-devolucion";
import { RegistrarDevolucion } from "./_componentes/registrar-devolucion";
import { TarjetaCompensacion } from "./_componentes/tarjeta-compensacion";
import { TarjetaDevolucion } from "./_componentes/tarjeta-devolucion";

/**
 * «Reembolsos y créditos» (spec pedido confiable §8.2; solo administradora).
 * Pestañas por `?pestana=`; `?pedido=<id>` acota a un pedido (el detalle enlaza
 * aquí). Los cargadores distinguen error de vacío.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REJILLA = "grid grid-cols-1 gap-5 lg:grid-cols-2";

const VACIO: Record<PestanaReembolsos, string> = {
  "por-transferir": "No hay reembolsos por transferir. 🌸",
  "esperando-eleccion": "Nadie está esperando elegir.",
  propuestas: "No hay propuestas de retraso por confirmar.",
  "creditos-pendientes": "No hay saldos a favor esperando que la clienta cree su cuenta.",
  "por-atender": "No hay pedidos cancelados con dinero sin compensar.",
  "sistema-anterior": "No quedan reembolsos del sistema anterior por confirmar.",
  devoluciones: "No hay devoluciones ni reclamaciones abiertas.",
  historial: "Todavía no hay compensaciones cerradas.",
};

function Resultado<T>({
  carga,
  vacio,
  children,
}: {
  carga: Carga<T>;
  vacio: string;
  children: (filas: T[]) => ReactNode;
}) {
  if (!carga.ok) {
    return (
      // text-[#9a4a4a] y no text-rojo: AA sobre #fbedec (preflight, sección A).
      <p role="alert" className="rounded-md border border-rojo/40 bg-[#fbedec] px-6 py-6 text-sm text-[#9a4a4a]">
        No se pudo cargar esta lista. Recarga la página; si sigue fallando, avisa a soporte.
      </p>
    );
  }
  if (carga.filas.length === 0) {
    return (
      <div className="rounded-md border border-linea bg-white px-6 py-12 text-center">
        <p className="text-sm text-gris">{vacio}</p>
      </div>
    );
  }
  return <>{children(carga.filas)}</>;
}

function Pestanas({ actual }: { actual: PestanaReembolsos }) {
  return (
    <nav aria-label="Pestañas de reembolsos" className="mb-5 flex flex-wrap gap-2">
      {PESTANAS_REEMBOLSOS.map((p) => (
        <Link
          key={p.clave}
          href={`/panel/reembolsos?pestana=${p.clave}`}
          aria-current={p.clave === actual ? "page" : undefined}
          // text-rosa-osc: rosa-vivo sobre rosa-suave da 3.77, bajo AA (como en validacion-pagos).
          className={`rounded-full border px-3 py-1 text-xs transition-colors ${
            p.clave === actual
              ? "border-rosa-vivo bg-rosa-suave text-rosa-osc"
              : "border-linea bg-white text-gris hover:border-dorado"
          }`}
        >
          {p.etiqueta}
        </Link>
      ))}
    </nav>
  );
}

interface Ajustes {
  diasEnvio: number;
  diasOferta: number;
  activadoEn: string | null;
  /** B4 T5 (D1): % del tope del descuento por daño (clave `devoluciones`). */
  topeDescuentoPct: number;
  /** No se pudo leer `configuracion`: «Por atender» muestra el error, no el vacío. */
  error: boolean;
}

async function leerAjustes(sb: Awaited<ReturnType<typeof createClient>>): Promise<Ajustes> {
  const { data, error } = await sb
    .from("configuracion")
    .select("clave, valor")
    .in("clave", ["plazos", "pedido_confiable", "devoluciones"]);
  const de = (clave: string) =>
    ((data ?? []).find((f) => f.clave === clave)?.valor ?? {}) as Record<string, unknown>;
  return {
    diasEnvio: Number(de("plazos").devolucion_envio_dias_habiles ?? 10),
    diasOferta: Number(de("plazos").retraso_oferta_dias_habiles ?? 3),
    activadoEn: typeof de("pedido_confiable").activado_en === "string" ? (de("pedido_confiable").activado_en as string) : null,
    topeDescuentoPct: leerTopeDescuento(de("devoluciones")),
    error: Boolean(error),
  };
}

const FORM_PROPUESTAS = "form-propuestas";

function cabecera(pestana: PestanaReembolsos): ReactNode {
  if (pestana === "propuestas") return <ConfirmarPropuestas formId={FORM_PROPUESTAS} />;
  if (pestana === "devoluciones") return <RegistrarDevolucion />;
  return null;
}

function accionesCompensacion(fila: FilaCompensacion, pestana: PestanaReembolsos): ReactNode {
  const ids = { compensacionId: fila.id, pedidoId: fila.pedido.id };
  switch (fila.estado) {
    case "esperando_eleccion":
      return (
        <div className="space-y-3">
          <RegistrarEleccion
            {...ids}
            opciones={fila.opciones}
            telefono={fila.pedido.telefono}
            reembolsoPor={fila.pedido.reembolso_por}
          />
          <Bonificacion {...ids} causa={fila.causa} />
          <CancelarCompensacion {...ids} />
        </div>
      );
    case "por_transferir": {
      // B4 T7 (C/H4; T&C 10.7, D7): mientras no se transfiera, la clienta puede cambiar a saldo a favor.
      const aSaldo = puedeCambiarASaldo(fila);
      return (
        <div className="space-y-3">
          {fila.medio_devolucion === "efectivo" ? (
            <MarcarEfectivo {...ids} puedeCambiarASaldo={aSaldo} />
          ) : (
            <>
              {fila.cuenta ? <ClabeRevelable compensacionId={fila.id} ultimos4={fila.cuenta.clabe_ultimos4} /> : null}
              <MarcarTransferido
                {...ids}
                disponible={puedeTransferirYa(fila)}
                numero={fila.pedido.numero}
                medioPropuesto={fila.medio_devolucion === "mercadopago" ? "mercadopago" : "transferencia"}
                puedeCambiarASaldo={aSaldo}
              />
            </>
          )}
          {aSaldo ? (
            <RegistrarEleccion
              {...ids}
              opciones={["credito"]}
              telefono={fila.pedido.telefono}
              reembolsoPor={fila.pedido.reembolso_por}
              cambioASaldo
              medio={
                fila.medio_devolucion === "efectivo" || fila.medio_devolucion === "mercadopago"
                  ? fila.medio_devolucion
                  : "transferencia"
              }
            />
          ) : null}
          <Bonificacion {...ids} causa={fila.causa} />
          <Reabrir {...ids} />
          <CancelarCompensacion {...ids} />
        </div>
      );
    }
    case "transferido":
      return (
        <div className="space-y-3">
          <Bonificacion {...ids} causa={fila.causa} />
          <Reabrir {...ids} />
        </div>
      );
    case "credito_pendiente_cuenta":
      return (
        <div className="space-y-3">
          <Bonificacion {...ids} causa={fila.causa} />
          <CancelarCompensacion {...ids} />
        </div>
      );
    case "propuesta":
      // B5 T1 (T&C 6.12): no se descarta; termina sola al registrar la llegada.
      return pestana === "propuestas" ? (
        <RegistrarLlegadaPropuesta pedidoId={ids.pedidoId} productos={fila.productos} />
      ) : null;
    default:
      return null;
  }
}

function accionesPorAtender(fila: FilaPorAtender, legado: boolean): ReactNode {
  return (
    <div className="space-y-3">
      <RegistrarCompensacion
        pedidoId={fila.pedido.id}
        causas={["cancelacion_con_pago"]}
        opciones={fila.opciones}
        tope={fila.bp}
        devolucionId={null}
        reclamadoEnInicial={null}
      />
      {legado ? <ReembolsoFuera pedidoId={fila.pedido.id} /> : null}
    </div>
  );
}

function accionesDevolucion(fila: FilaDevolucion, topeDescuentoPct: number): ReactNode {
  const ids = { devolucionId: fila.id, pedidoId: fila.pedido.id };
  // B4-bis T18: ya repuesta (reposición o reembolso, T&C 7.3), solo falta la guía de la pieza nueva.
  if (fila.estado === "repuesta") return <GuiaReposicion {...ids} />;
  const solicitada = fila.estado === "solicitada";
  // Las piezas que se pueden reponer: las vivas de la reclamación (todo el pedido si no nombra piezas),
  // sin la preventa que espera en un mixto con lo de existencia enviado (B4-bis T18b; piezasAReponer).
  const aReponer = fila.a_reponer;
  return (
    <div className="space-y-3">
      {solicitada && !fila.enviado_en ? <MarcarEnviada {...ids} /> : null}
      {solicitada ? <MarcarRecibida {...ids} esRevocacion={fila.tipo === "revocacion"} cancela={fila.cancela_al_recibir} /> : null}
      {solicitada && fila.tipo === "revocacion" ? (
        // B4 T5 (C/H3): la página ya es solo de la administradora, que es quien descuenta dinero.
        <RecibirConDescuento {...ids} valor={fila.valor_piezas} pct={topeDescuentoPct} />
      ) : null}
      {fila.tipo !== "revocacion" ? (
        // Reclamación (A.2): la compensación la ofrece la dueña, con la fecha del reclamo (LFPC 93).
        <RegistrarCompensacion
          pedidoId={fila.pedido.id}
          causas={["defecto", "paqueteria"]}
          opciones={opcionesDevolucion(fila.pedido.metodo_pago)}
          tope={fila.bp}
          devolucionId={fila.id}
          reclamadoEnInicial={fila.avisado_en}
        />
      ) : null}
      {fila.tipo !== "revocacion" && aReponer.length > 0 ? (
        // B4-bis T18 (T&C 7.3): o el reembolso (arriba) o la pieza nueva, a elección de la clienta.
        <ReponerPieza {...ids} renglones={aReponer} />
      ) : null}
      {puedeRechazarDevolucion(fila) ? (
        // B4 T6: una reclamación también se rechaza ya recibida (no procede); una revocación, no.
        <RechazarDevolucion {...ids} esRevocacion={fila.tipo === "revocacion"} />
      ) : null}
    </div>
  );
}

function listaCompensaciones(
  filas: FilaCompensacion[],
  pestana: PestanaCompensaciones,
  inhabiles: Inhabiles,
  diasOferta: number,
): ReactNode {
  return (
    <ul className={REJILLA}>
      {filas.map((f) => {
        const propuestaEn = pestana === "propuestas" ? f.propuesta_en : null;
        const semaforo =
          pestana === "por-transferir"
            ? semaforoReembolso(f, inhabiles)
            : propuestaEn
              ? semaforoPropuesta(propuestaEn, diasOferta, inhabiles)
              : "normal";
        return (
          <li key={f.id}>
            <TarjetaCompensacion fila={f} semaforo={semaforo}>
              {propuestaEn ? (
                <div className="mb-3 space-y-2">
                  <p className="text-sm text-tinta">
                    Sale sola el {fechaHoraPanel(saleSolaEl(propuestaEn, diasOferta, inhabiles).toISOString())} si
                    antes no la confirmas ni registras la llegada de la pieza.
                  </p>
                  <label className="flex items-center gap-2 text-sm text-tinta">
                    <input type="checkbox" form={FORM_PROPUESTAS} name="ids" value={f.id} className="h-4 w-4 accent-rosa-vivo" />
                    Confirmar esta propuesta
                  </label>
                </div>
              ) : null}
              {accionesCompensacion(f, pestana)}
            </TarjetaCompensacion>
          </li>
        );
      })}
    </ul>
  );
}
// ── fin de lo que reemplazan las Tareas 7 y 8 ─────────────────────────────────

export default async function PaginaReembolsos({
  searchParams,
}: {
  searchParams: Promise<{ pestana?: string; pagina?: string; pedido?: string }>;
}) {
  await requiereRol(["administradora"]);

  const sp = await searchParams;
  const pestana = pestanaReembolsosDe(sp.pestana);
  // paginaSegura: `?pagina=Infinity` o basura no deben llegar a `.range` (H10).
  const pagina = paginaSegura(Number(sp.pagina ?? 0));
  const pedidoId = sp.pedido && UUID.test(sp.pedido) ? sp.pedido : undefined;
  const supabase = await createClient();
  const [inhabilesLeidos, ajustes] = await Promise.all([leerInhabiles(supabase), leerAjustes(supabase)]);
  // shortcut: si no se pudieron leer los días inhábiles, el semáforo cuenta solo fines de semana.
  const inhabiles: Inhabiles = inhabilesLeidos ?? new Map();

  // null = la lista no cargó: el subtítulo no puede decir «0 …» como si estuviera vacía.
  let total: number | null = 0;
  let lista: ReactNode;
  if (pestana === "devoluciones") {
    const c = await cargarDevoluciones(supabase, pagina, pedidoId);
    total = c.ok ? c.total : null;
    lista = (
      <Resultado carga={c} vacio={VACIO.devoluciones}>
        {(filas) => (
          <ul className={REJILLA}>
            {filas.map((f) => (
              <li key={f.id}>
                <TarjetaDevolucion fila={f} inhabiles={inhabiles} diasEnvio={ajustes.diasEnvio}>
                  {accionesDevolucion(f, ajustes.topeDescuentoPct)}
                </TarjetaDevolucion>
              </li>
            ))}
          </ul>
        )}
      </Resultado>
    );
  } else if (pestana === "por-atender" || pestana === "sistema-anterior") {
    const legado = pestana === "sistema-anterior";
    // Sin la fecha de activación no se sabe qué cancelados cuentan: error, nunca «no hay nada».
    const c: Carga<FilaPorAtender> = legado
      ? await cargarSistemaAnterior(supabase, pagina)
      : ajustes.error
        ? { ok: false }
        : await cargarPorAtender(supabase, ajustes.activadoEn, pagina);
    total = c.ok ? c.total : null;
    lista = (
      <Resultado carga={c} vacio={VACIO[pestana]}>
        {(filas) => (
          <ul className={REJILLA}>
            {filas.map((f) => (
              <li key={f.pedido.id}>
                <TarjetaPorAtender fila={f} legado={legado}>
                  {accionesPorAtender(f, legado)}
                </TarjetaPorAtender>
              </li>
            ))}
          </ul>
        )}
      </Resultado>
    );
  } else {
    const c = await cargarCompensaciones(supabase, pestana, pagina, pedidoId);
    total = c.ok ? c.total : null;
    lista = (
      <Resultado carga={c} vacio={VACIO[pestana]}>
        {(filas) => listaCompensaciones(filas, pestana, inhabiles, ajustes.diasOferta)}
      </Resultado>
    );
  }

  return (
    <div>
      <EncabezadoPanel
        titulo="Reembolsos y créditos"
        subtitulo={
          total === null
            ? undefined
            : `${total} en «${PESTANAS_REEMBOLSOS.find((p) => p.clave === pestana)?.etiqueta}»`
        }
      />
      {/* Lo que deja una acción tras la recarga dura (p. ej. «Compensación por $…», B4 T5). */}
      <AvisoTrasRecarga />
      <Pestanas actual={pestana} />
      {cabecera(pestana)}
      {lista}
      <div className="mt-6">
        <Paginacion
          pagina={pagina}
          total={total ?? 0}
          porPagina={POR_PAGINA_REEMBOLSOS}
          basePath="/panel/reembolsos"
          parametros={{ pestana, ...(pedidoId ? { pedido: pedidoId } : {}) }}
        />
      </div>
    </div>
  );
}
