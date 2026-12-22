import Link from "next/link";
import type { ReactNode } from "react";
import Paginacion from "@/components/ui/Paginacion";
import { requiereRol } from "@/lib/auth/roles";
import {
  cargarArchivados,
  cargarEsperando,
  cargarRondas,
  PESTANAS,
  pestanaDe,
  POR_PAGINA_COMPROBANTES,
  pedidosConExistenciaFuera,
  pedidosConPreventaCaida,
  reembolsosPorAnular,
  type Carga,
  type Pestana,
} from "@/lib/datos/comprobantes-admin";
import { motivoNoReactivable } from "@/lib/comprobantes/revision";
import { crearClienteAdmin } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { EncabezadoPanel } from "../_componentes/etiquetas";
import { AccionesEsperando } from "./_componentes/acciones-esperando";
import { AccionesRonda } from "./_componentes/acciones-ronda";
import { ExtenderEnBloque } from "./_componentes/extender-en-bloque";
import { ListaArchivados } from "./_componentes/lista-archivados";
import { TarjetaEsperando } from "./_componentes/tarjeta-esperando";
import { TarjetaRonda } from "./_componentes/tarjeta-ronda";

/**
 * «Comprobantes» (spec pedido confiable §8.1). La ruta /panel/validacion-pagos
 * se conserva. Pestañas por `?pestana=`; `?pedido=<id>` acota a un pedido (el
 * detalle enlaza aquí). Los cargadores distinguen error de vacío.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const VACIO: Record<Pestana, string> = {
  "por-revisar": "No hay comprobantes por revisar. 🌸",
  tardios: "No hay pagos tardíos.",
  esperando: "No hay pagos esperando.",
  archivados: "Todavía no hay comprobantes archivados.",
};

const SUBTITULO: Record<Pestana, string> = {
  "por-revisar": "ronda(s) por revisar",
  tardios: "pago(s) tardío(s)",
  esperando: "pago(s) esperando",
  archivados: "comprobante(s) archivado(s)",
};

const REJILLA = "grid grid-cols-1 gap-5 lg:grid-cols-2";

/** Error, vacío o la lista: el panel viejo mostraba «vacío» cuando la lectura fallaba. */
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
    // text-[#9a4a4a] y no text-rojo: AA sobre #fbedec (preflight, sección A).
    return (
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

function Pestanas({ actual, pedidoId }: { actual: Pestana; pedidoId?: string }) {
  return (
    <nav aria-label="Pestañas de comprobantes" className="mb-5 flex flex-wrap gap-2">
      {PESTANAS.map((p) => {
        const qs = new URLSearchParams({ pestana: p.clave });
        if (pedidoId) qs.set("pedido", pedidoId);
        return (
          <Link
            key={p.clave}
            href={`/panel/validacion-pagos?${qs.toString()}`}
            aria-current={p.clave === actual ? "page" : undefined}
            // text-rosa-osc: rosa-vivo sobre rosa-suave da 3.77, bajo AA (preflight, sección A).
            className={`rounded-full border px-3 py-1 text-xs transition-colors ${
              p.clave === actual
                ? "border-rosa-vivo bg-rosa-suave text-rosa-osc"
                : "border-linea bg-white text-gris hover:border-dorado"
            }`}
          >
            {p.etiqueta}
          </Link>
        );
      })}
    </nav>
  );
}

export default async function PaginaComprobantes({
  searchParams,
}: {
  searchParams: Promise<{ pestana?: string; pagina?: string; pedido?: string }>;
}) {
  // Archivados lee `comprobantes` con RLS `es_admin` (almacén también entra): el rol se exige aquí.
  const personal = await requiereRol(["administradora", "auxiliar"]);
  const esAdministradora = personal.rol === "administradora";

  const sp = await searchParams;
  const pestana = pestanaDe(sp.pestana);
  const pagina = Math.max(0, Number(sp.pagina ?? 0) || 0);
  const pedidoId = sp.pedido && UUID.test(sp.pedido) ? sp.pedido : undefined;
  const supabase = await createClient();

  // null = la lista no cargó: el subtítulo no puede decir «0 …» como si estuviera vacía.
  let total: number | null = 0;
  let lista: ReactNode;
  if (pestana === "esperando") {
    const c = await cargarEsperando(supabase, pagina, pedidoId);
    total = c.ok ? c.total : null;
    lista = (
      <>
        {esAdministradora ? <ExtenderEnBloque /> : null}
        <Resultado carga={c} vacio={VACIO.esperando}>
          {(filas) => (
            <ul className={REJILLA}>
              {filas.map((f) => (
                <TarjetaEsperando key={f.pago_id} fila={f}>
                  <AccionesEsperando fila={f} />
                </TarjetaEsperando>
              ))}
            </ul>
          )}
        </Resultado>
      </>
    );
  } else if (pestana === "archivados") {
    const c = await cargarArchivados(supabase, pagina, pedidoId);
    total = c.ok ? c.total : null;
    lista = (
      <Resultado carga={c} vacio={VACIO.archivados}>
        {(filas) => <ListaArchivados filas={filas} />}
      </Resultado>
    );
  } else {
    const c = await cargarRondas(supabase, pestana, pagina, pedidoId);
    total = c.ok ? c.total : null;
    // B4-bis T15: el reembolso «por transferir» que aprobar anularía (cliente de servicio: ya pasó requiereRol).
    const porAnular = await reembolsosPorAnular(crearClienteAdmin(), c.ok ? c.filas.map((f) => f.pago_id) : []);
    // B4-bis T18b: con lo de existencia fuera, «registrar y compensar» no aplica (solo cuenta en «Por revisar»).
    const conExistenciaFuera =
      pestana === "por-revisar"
        ? await pedidosConExistenciaFuera(crearClienteAdmin(), c.ok ? c.filas.map((f) => f.pedido_id) : [])
        : new Set<string>();
    // B7-ter T1 (D-d): el saldo de una preventa que venció, con el pedido vivo con lo de existencia.
    const conPreventaCaida =
      pestana === "por-revisar"
        ? await pedidosConPreventaCaida(crearClienteAdmin(), c.ok ? c.filas.map((f) => f.pedido_id) : [])
        : new Map<string, boolean>();
    lista = (
      <Resultado carga={c} vacio={VACIO[pestana]}>
        {(filas) => (
          <ul className={REJILLA}>
            {filas.map((f) => (
              <TarjetaRonda key={f.pago_id} fila={f}>
                <AccionesRonda
                  fila={f}
                  tardio={pestana === "tardios"}
                  esAdministradora={esAdministradora}
                  motivoNoReactivable={pestana === "tardios" ? motivoNoReactivable(f) : null}
                  reembolsoPorAnular={porAnular.get(f.pago_id)}
                  existenciaFuera={conExistenciaFuera.has(f.pedido_id)}
                  saldoCaido={f.concepto === "saldo" && conPreventaCaida.has(f.pedido_id)}
                  adelantadoEnSaldo={conPreventaCaida.get(f.pedido_id) === true}
                />
              </TarjetaRonda>
            ))}
          </ul>
        )}
      </Resultado>
    );
  }

  const parametros: Record<string, string> = { pestana };
  if (pedidoId) parametros.pedido = pedidoId;

  return (
    <div>
      <EncabezadoPanel titulo="Comprobantes" subtitulo={total === null ? undefined : `${total} ${SUBTITULO[pestana]}`} />
      <Pestanas actual={pestana} pedidoId={pedidoId} />
      {pedidoId ? (
        <p className="mb-4 text-xs text-gris">
          Solo un pedido ·{" "}
          <Link href={`/panel/validacion-pagos?pestana=${pestana}`} className="text-dorado-osc hover:underline">
            Ver todos
          </Link>
        </p>
      ) : null}
      {lista}
      <Paginacion
        pagina={pagina}
        total={total ?? 0}
        porPagina={POR_PAGINA_COMPROBANTES}
        basePath="/panel/validacion-pagos"
        parametros={parametros}
      />
    </div>
  );
}
