import Link from "next/link";
import { redirect } from "next/navigation";
import { requiereRol } from "@/lib/auth/roles";
import { buscarClientasPanel, buscarPedidosPanel, type FilaClientaPanel } from "@/lib/datos/buscar-panel";
import { formatearInstante } from "@/lib/fechas";
import { caracteresUtiles, limpiarBusqueda, pedidoDestino, TOPE_BUSQUEDA } from "@/lib/panel/busqueda";
import { EncabezadoPanel } from "../_componentes/etiquetas";
import { TablaPedidosPanel } from "../_componentes/tabla-pedidos-panel";

/**
 * Parte 1 (0051) · Buscar un pedido o a una clienta (la caja de la cabecera manda aquí con ?q=). Con el número
 * de un solo pedido lleva directo a su detalle; si no, «Pedidos» (administradora y auxiliar) y «Clientas»
 * (solo la administradora; cada una enlaza a su ficha). La base vuelve a revisar el rol (0051).
 */

const AYUDA = "Escribe el número de pedido, el correo, el nombre o el teléfono (al menos 2 letras o números).";
const AFINAR = `Mostramos los ${TOPE_BUSQUEDA} más recientes. Escribe algo más para afinar la búsqueda.`;

function formatearFecha(iso: string): string {
  return formatearInstante(iso, { day: "numeric", month: "short", year: "numeric" });
}

function TablaClientas({ clientas }: { clientas: FilaClientaPanel[] }) {
  return (
    <div className="overflow-x-auto rounded-md border border-linea bg-white">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-linea text-left text-xs uppercase tracking-wider text-gris">
            <th className="px-4 py-3 font-semibold">Clienta</th>
            <th className="px-4 py-3 font-semibold">Contacto</th>
            <th className="px-4 py-3 font-semibold">Alta</th>
            <th className="px-4 py-3 font-semibold">Nº de pedidos</th>
          </tr>
        </thead>
        <tbody>
          {clientas.map((c) => (
            <tr key={c.id} className="border-b border-linea last:border-0 hover:bg-crema">
              <td className="px-4 py-3">
                <Link href={`/panel/clientes/${c.id}`} className="text-tinta hover:text-dorado-osc hover:underline">
                  {c.nombre ?? "Sin nombre"}
                </Link>
              </td>
              <td className="px-4 py-3">
                <div className="text-tinta">{c.email ?? "—"}</div>
                <div className="text-xs text-gris">{c.telefono ?? "Sin teléfono"}</div>
              </td>
              <td className="px-4 py-3 text-gris">{formatearFecha(c.creadoEn)}</td>
              <td className="px-4 py-3 font-serif text-tinta">{c.pedidos}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default async function PaginaBuscar({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[] }>;
}) {
  const admin = await requiereRol(["administradora", "auxiliar"]);
  const q = limpiarBusqueda((await searchParams).q);

  if (caracteresUtiles(q) < 2) {
    return (
      <div>
        <EncabezadoPanel titulo="Buscar" />
        <p className="text-sm text-gris">{AYUDA}</p>
      </div>
    );
  }

  const pedidos = await buscarPedidosPanel(q);
  // redirect lanza: va fuera de cualquier try/catch.
  const destino = pedidoDestino(q, pedidos);
  if (destino) redirect(`/panel/pedidos/${destino}`);

  const veClientas = admin.rol === "administradora";
  const clientas = veClientas ? await buscarClientasPanel(q) : [];

  if (pedidos.length === 0 && clientas.length === 0) {
    return (
      <div>
        <EncabezadoPanel titulo="Buscar" subtitulo={`Resultados para «${q}»`} />
        <div className="rounded-md border border-linea bg-white px-6 py-10 text-center">
          <p className="text-sm text-tinta">{`No encontramos nada con "${q}".`}</p>
          <p className="mt-2 text-sm text-gris">{AYUDA}</p>
        </div>
      </div>
    );
  }

  return (
    <div>
      <EncabezadoPanel titulo="Buscar" subtitulo={`Resultados para «${q}»`} />

      <section aria-labelledby="resultados-pedidos" className="mb-8">
        <h2 id="resultados-pedidos" className="mb-3 font-serif text-lg text-tinta">
          Pedidos ({pedidos.length})
        </h2>
        {pedidos.length >= TOPE_BUSQUEDA ? <p className="mb-3 text-xs text-gris">{AFINAR}</p> : null}
        {pedidos.length === 0 ? (
          <p className="text-sm text-gris">Ningún pedido coincide.</p>
        ) : (
          <TablaPedidosPanel pedidos={pedidos} />
        )}
      </section>

      {veClientas ? (
        <section aria-labelledby="resultados-clientas">
          <h2 id="resultados-clientas" className="mb-3 font-serif text-lg text-tinta">
            Clientas ({clientas.length})
          </h2>
          {clientas.length >= TOPE_BUSQUEDA ? <p className="mb-3 text-xs text-gris">{AFINAR}</p> : null}
          {clientas.length === 0 ? (
            <p className="text-sm text-gris">Ninguna clienta coincide.</p>
          ) : (
            <TablaClientas clientas={clientas} />
          )}
        </section>
      ) : null}
    </div>
  );
}
