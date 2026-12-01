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
import { semaforoReembolso } from "@/lib/reembolsos/presentacion";
import { createClient } from "@/lib/supabase/server";
import { EncabezadoPanel } from "../_componentes/etiquetas";
import { TarjetaPorAtender } from "./_componentes/fila-por-atender";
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
}

async function leerAjustes(sb: Awaited<ReturnType<typeof createClient>>): Promise<Ajustes> {
  const { data } = await sb.from("configuracion").select("clave, valor").in("clave", ["plazos", "pedido_confiable"]);
  const de = (clave: string) =>
    ((data ?? []).find((f) => f.clave === clave)?.valor ?? {}) as Record<string, unknown>;
  return {
    diasEnvio: Number(de("plazos").devolucion_envio_dias_habiles ?? 10),
    diasOferta: Number(de("plazos").retraso_oferta_dias_habiles ?? 3),
    activadoEn: typeof de("pedido_confiable").activado_en === "string" ? (de("pedido_confiable").activado_en as string) : null,
  };
}

// ── Las Tareas 7 y 8 reemplazan estas funciones completas ─────────────────────
function cabecera(_pestana: PestanaReembolsos): ReactNode {
  return null;
}

function accionesCompensacion(_fila: FilaCompensacion, _pestana: PestanaReembolsos): ReactNode {
  return null;
}

function accionesPorAtender(_fila: FilaPorAtender, _legado: boolean): ReactNode {
  return null;
}

function accionesDevolucion(_fila: FilaDevolucion): ReactNode {
  return null;
}

function listaCompensaciones(
  filas: FilaCompensacion[],
  pestana: PestanaCompensaciones,
  inhabiles: Inhabiles,
  _diasOferta: number,
): ReactNode {
  return (
    <ul className={REJILLA}>
      {filas.map((f) => (
        <li key={f.id}>
          <TarjetaCompensacion
            fila={f}
            semaforo={pestana === "por-transferir" ? semaforoReembolso(f, inhabiles) : "normal"}
          >
            {accionesCompensacion(f, pestana)}
          </TarjetaCompensacion>
        </li>
      ))}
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

  let total = 0;
  let lista: ReactNode;
  if (pestana === "devoluciones") {
    const c = await cargarDevoluciones(supabase, pagina, pedidoId);
    total = c.ok ? c.total : 0;
    lista = (
      <Resultado carga={c} vacio={VACIO.devoluciones}>
        {(filas) => (
          <ul className={REJILLA}>
            {filas.map((f) => (
              <li key={f.id}>
                <TarjetaDevolucion fila={f} inhabiles={inhabiles} diasEnvio={ajustes.diasEnvio}>
                  {accionesDevolucion(f)}
                </TarjetaDevolucion>
              </li>
            ))}
          </ul>
        )}
      </Resultado>
    );
  } else if (pestana === "por-atender" || pestana === "sistema-anterior") {
    const legado = pestana === "sistema-anterior";
    const c = legado
      ? await cargarSistemaAnterior(supabase, pagina)
      : await cargarPorAtender(supabase, ajustes.activadoEn, pagina);
    total = c.ok ? c.total : 0;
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
    total = c.ok ? c.total : 0;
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
        subtitulo={`${total} en «${PESTANAS_REEMBOLSOS.find((p) => p.clave === pestana)?.etiqueta}»`}
      />
      <Pestanas actual={pestana} />
      {cabecera(pestana)}
      {lista}
      <div className="mt-6">
        <Paginacion
          pagina={pagina}
          total={total}
          porPagina={POR_PAGINA_REEMBOLSOS}
          basePath="/panel/reembolsos"
          parametros={{ pestana, ...(pedidoId ? { pedido: pedidoId } : {}) }}
        />
      </div>
    </div>
  );
}
