import Link from "next/link";
import { notFound } from "next/navigation";
import { requiereRol } from "@/lib/auth/roles";
import { mesAnio } from "@/lib/checkout/entrega";
import { obtenerDetallePreventa } from "@/lib/datos/preventas-panel";
import { pesos } from "@/lib/formato";
import { faltaPara, pasoEnFila, TEXTO_ESTADO, textoCierre } from "@/lib/preventas/estado";
import { EncabezadoPanel } from "../../_componentes/etiquetas";
import { AccionesProducto, RegistrarLlegada, SaltarEnFila } from "./_componentes/acciones-producto";

/**
 * Detalle de una preventa (spec preventas §6): la fila en orden de compra y las
 * acciones. La auxiliar registra llegadas; lo demás es de la administradora (la BD
 * lo vuelve a revisar en cada RPC).
 */
export default async function PaginaPreventa({ params }: { params: Promise<{ id: string }> }) {
  const admin = await requiereRol(["administradora", "auxiliar"]);
  const { id } = await params;
  const detalle = await obtenerDetallePreventa(id);
  const p = detalle?.producto;
  if (!detalle || !p) notFound();

  const esAdministradora = admin.rol === "administradora";
  const ahora = new Date();
  const falta = p.cierre_en ? faltaPara(p.cierre_en, ahora) : null;

  return (
    <div className="space-y-6">
      <nav className="text-sm text-gris">
        <Link href="/panel/preventas" className="hover:text-tinta">
          Preventas
        </Link>
        <span className="mx-2 text-linea">/</span>
        <span className="text-tinta">{p.nombre}</span>
      </nav>

      <EncabezadoPanel
        titulo={p.nombre}
        subtitulo={`${TEXTO_ESTADO[p.estado]} · llega en ${p.fecha_estimada ? mesAnio(p.fecha_estimada) : "fecha por definir"}`}
      />

      <dl className="grid gap-3 text-sm sm:grid-cols-3">
        <div>
          <dt className="text-xs text-gris">Cierre</dt>
          <dd className="text-tinta">
            {p.cierre_en ? `${textoCierre(p.cierre_en)}${falta ? ` · faltan ${falta}` : ""}` : "Sin cierre"}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-gris">Cupo</dt>
          <dd className="text-tinta">{p.cupo ? `${p.apartadas} de ${p.cupo} lugares` : "Sin límite"}</dd>
        </div>
        <div>
          <dt className="text-xs text-gris">Por persona</dt>
          <dd className="text-tinta">{p.limite ? `Hasta ${p.limite}` : "Sin límite"}</dd>
        </div>
      </dl>
      <p className="text-sm text-gris">
        Apartadas {p.apartadas} · Pagadas al 100 % {p.pagadas} · Por liquidar {p.por_liquidar} · En gracia {p.en_gracia} ·
        Llegadas {p.llegadas} · Canceladas {p.canceladas}
      </p>

      {p.estado !== "cancelada" ? <RegistrarLlegada variantes={detalle.variantes} /> : null}

      <section aria-labelledby="titulo-fila">
        <h2 id="titulo-fila" className="mb-2 text-xs uppercase tracking-wider text-gris">
          Fila (orden de compra)
        </h2>
        {detalle.fila.length === 0 ? (
          <p className="rounded-md border border-linea bg-white px-5 py-4 text-sm text-gris">
            No hay pedidos abiertos de esta preventa.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-md border border-linea bg-white">
            <table className="w-full min-w-[760px] text-sm">
              <caption className="sr-only">Fila de pedidos</caption>
              <thead>
                <tr className="border-b border-linea text-left text-xs uppercase tracking-wider text-gris">
                  <th className="px-3 py-3 font-semibold">#</th>
                  <th className="px-3 py-3 font-semibold">Pedido</th>
                  <th className="px-3 py-3 font-semibold">Clienta</th>
                  <th className="px-3 py-3 font-semibold">Piezas</th>
                  <th className="px-3 py-3 font-semibold">Anticipo</th>
                  <th className="px-3 py-3 font-semibold">Saldo</th>
                  <th className="px-3 py-3 font-semibold">Paso</th>
                  {esAdministradora ? <th className="px-3 py-3 font-semibold">Acción</th> : null}
                </tr>
              </thead>
              <tbody>
                {detalle.fila.map((r, i) => (
                  <tr key={r.item_id} className="border-b border-linea align-top last:border-0">
                    <td className="px-3 py-3 text-gris">{i + 1}</td>
                    <td className="px-3 py-3">
                      <Link href={`/panel/pedidos/${r.pedido_id}`} className="text-rosa-osc underline">
                        {r.numero}
                      </Link>
                      {detalle.variantes.length > 1 && r.variante_desc ? (
                        <span className="block text-xs text-gris">{r.variante_desc}</span>
                      ) : null}
                    </td>
                    <td className="px-3 py-3 text-tinta">{r.clienta ?? "—"}</td>
                    <td className="px-3 py-3 font-mono text-tinta">
                      {r.piezas_apartadas} / {r.cantidad}
                    </td>
                    <td className="px-3 py-3 font-mono text-tinta">{pesos(r.anticipo)}</td>
                    <td className="px-3 py-3 font-mono text-tinta">{pesos(r.saldo)}</td>
                    <td className="px-3 py-3 text-tinta">{pasoEnFila(r, ahora)}</td>
                    {esAdministradora ? (
                      <td className="px-3 py-3">
                        {r.verificado && !r.llegada_registrada_en && !r.saltado_en ? (
                          <SaltarEnFila itemId={r.item_id} numero={r.numero} />
                        ) : null}
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {esAdministradora ? <AccionesProducto producto={p} /> : null}
    </div>
  );
}
