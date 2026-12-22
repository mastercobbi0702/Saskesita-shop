import { requiereRol } from "@/lib/auth/roles";
import {
  reporteVentas,
  reporteProductos,
  reportePedidos,
  reporteClientes,
  UMBRAL_STOCK_BAJO,
  ventasPorMes,
} from "@/lib/datos/reportes-admin";
import { nombreMes } from "@/lib/reportes/ventas";
import { pesos } from "@/lib/formato";
import { EncabezadoPanel, etiquetaEstado } from "../_componentes/etiquetas";
import type { EstadoPedido } from "@/types/database";

/**
 * Reportes: cinco bloques con datos reales (ventas, ventas por mes y por tipo,
 * productos/inventario, pedidos/envíos y clientes). Solo números y tablas, sin
 * gráficas. Cada bloque se alimenta de una consulta de agregación en `reportes-admin.ts`.
 */

/** Tarjeta con una métrica grande (etiqueta + valor + pie opcional). */
function TarjetaMetrica({
  etiqueta,
  valor,
  pie,
  alerta,
}: {
  etiqueta: string;
  valor: string | number;
  pie?: string;
  alerta?: boolean;
}) {
  return (
    <div className="rounded-md border border-linea bg-white p-5">
      <p className="text-xs uppercase tracking-wider text-gris">{etiqueta}</p>
      <p
        className={`mt-2 font-serif text-3xl ${
          alerta ? "text-rojo" : "text-tinta"
        }`}
      >
        {valor}
      </p>
      {pie ? <p className="mt-1 text-xs text-gris">{pie}</p> : null}
    </div>
  );
}

/**
 * B7-bis T1 (5a): un reporte que no se pudo leer (null) lo dice, como «Ventas por mes»; nunca un
 * $0.00 o un 0 falso.
 */
function NoSePudo({ que }: { que: string }) {
  return (
    <p role="alert" className="text-sm text-rojo">
      {`No se pudieron cargar ${que}. Recarga la página.`}
    </p>
  );
}

/** Sección de reporte con título y contenido. */
function BloqueReporte({
  titulo,
  subtitulo,
  children,
}: {
  titulo: string;
  subtitulo?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="mb-8">
      <h2 className="font-serif text-lg text-tinta">{titulo}</h2>
      {subtitulo ? (
        <p className="mb-4 mt-1 text-xs text-gris">{subtitulo}</p>
      ) : (
        <div className="mb-4" />
      )}
      {children}
    </section>
  );
}

export default async function PaginaReportes() {
  await requiereRol(["administradora"]);

  const [ventas, productos, pedidos, clientes, porMes] = await Promise.all([
    reporteVentas(),
    reporteProductos(),
    reportePedidos(),
    reporteClientes(),
    ventasPorMes(),
  ]);

  // Desglose de pedidos por estado (solo estados con al menos uno).
  const desglosePedidos = pedidos
    ? (Object.entries(pedidos.pedidosPorEstado) as [EstadoPedido, number][])
        .filter(([, n]) => n > 0)
        .sort((a, b) => b[1] - a[1])
    : [];

  return (
    <div>
      <EncabezadoPanel
        titulo="Reportes"
        subtitulo="Resumen de ventas, inventario, pedidos y clientes con datos reales."
      />

      {/* 1) Ventas / ingresos */}
      {/* B7-bis T1 (5b; FX-07/3): las cifras cuadran entre sí y con «Ventas por mes»: total vendido =
          productos (renglones vivos con el cupón) + envío − reclamaciones. «Devuelto» va aparte y no se
          suma (revisión de T1: sumarlo subía el total al cancelar un pedido que nunca se vendió). Ronda 2:
          ESTADOS_DEVUELTO también cuenta lo que falta transferir o elegir: «Devuelto o por devolver». */}
      <BloqueReporte
        titulo="Ventas e ingresos"
        subtitulo="«Total vendido» es lo que sigue vendido de los pedidos pagados, enviados y entregados: productos con el descuento del cupón y envío, ya sin lo devuelto. «Devuelto o por devolver» es el dinero de cancelaciones y devoluciones de cualquier pedido, también anticipos de preventas, que ya se les regresó a las clientas o que falta regresarles (por transferir o mientras eligen cómo); va aparte y no se suma al total."
      >
        {ventas === null ? (
          <NoSePudo que="las ventas" />
        ) : (
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
            <TarjetaMetrica
              etiqueta="Total vendido"
              valor={pesos(ventas.totalVendido)}
              pie={`Productos ${pesos(ventas.productos)} · Envío ${pesos(ventas.envio)}${
                ventas.reclamaciones > 0
                  ? ` · Reclamaciones −${pesos(ventas.reclamaciones)}`
                  : ""
              }`}
            />
            <TarjetaMetrica
              etiqueta="Devuelto o por devolver"
              valor={pesos(ventas.devuelto)}
              pie="Reembolsos y saldo a favor de cualquier pedido, ya dados o pendientes; no se suma al total"
            />
            <TarjetaMetrica
              etiqueta="Pedidos pagados"
              valor={ventas.numPedidos}
              pie="Cuentan como venta"
            />
            <TarjetaMetrica
              etiqueta="Ticket promedio"
              valor={pesos(ventas.ticketPromedio)}
              pie="Total vendido por pedido pagado"
            />
          </div>
        )}
      </BloqueReporte>

      {/* 1b) Ventas por mes y por tipo (las métricas que salieron de «Hoy») */}
      <BloqueReporte
        titulo="Ventas por mes"
        subtitulo="Cuenta el pedido desde que se pagó, sin los cancelados. Montos de los productos que siguen vendidos, con el descuento del cupón y sin envío (como «Productos» arriba)."
      >
        {porMes === null ? (
          <NoSePudo que="las ventas por mes" />
        ) : porMes.length === 0 ? (
          <p className="text-sm text-gris">Todavía no hay ventas.</p>
        ) : (
          <div className="overflow-x-auto rounded-md border border-linea bg-white">
            <table className="w-full text-sm">
              <caption className="sr-only">Ventas por mes y por tipo</caption>
              <thead>
                <tr className="border-b border-linea text-left text-xs uppercase tracking-wider text-gris">
                  <th scope="col" className="px-4 py-2">Mes</th>
                  <th scope="col" className="px-4 py-2">Existencia</th>
                  <th scope="col" className="px-4 py-2">Preventa</th>
                  <th scope="col" className="px-4 py-2">Total</th>
                </tr>
              </thead>
              <tbody>
                {porMes.map((m) => (
                  <tr key={m.mes} className="border-b border-linea last:border-0">
                    <th scope="row" className="px-4 py-2 text-left font-normal capitalize text-tinta">
                      {nombreMes(m.mes)}
                    </th>
                    <td className="px-4 py-2 text-tinta">
                      {pesos(m.existencia.monto)}{" "}
                      <span className="text-xs text-gris">· {m.existencia.pedidos} ped.</span>
                    </td>
                    <td className="px-4 py-2 text-tinta">
                      {pesos(m.preventa.monto)}{" "}
                      <span className="text-xs text-gris">· {m.preventa.pedidos} ped.</span>
                    </td>
                    <td className="px-4 py-2 font-serif text-tinta">{pesos(m.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </BloqueReporte>

      {/* 2) Productos / inventario */}
      <BloqueReporte
        titulo="Productos e inventario"
        subtitulo={
          productos
            ? `${productos.totalProductos} productos en el catálogo · ${productos.piezasTotales} piezas en inventario.`
            : undefined
        }
      >
        {productos === null ? (
          <NoSePudo que="los productos" />
        ) : (
          <>
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
              <TarjetaMetrica
                etiqueta="Activos"
                valor={productos.productosPorEstado.activo}
                pie="Publicados en la tienda"
              />
              <TarjetaMetrica
                etiqueta="Borradores"
                valor={productos.productosPorEstado.borrador}
                pie="Sin publicar"
              />
              <TarjetaMetrica
                etiqueta="Piezas en inventario"
                valor={productos.piezasTotales}
                pie="Stock total"
              />
              <TarjetaMetrica
                etiqueta="Variantes con stock bajo"
                valor={productos.variantesStockBajo}
                pie={`Quedan ${UMBRAL_STOCK_BAJO} piezas o menos`}
                alerta={productos.variantesStockBajo > 0}
              />
            </div>

            <div className="mt-5 rounded-md border border-linea bg-white p-6">
              <h3 className="font-serif text-base text-tinta">
                Top productos por unidades vendidas
              </h3>
              {productos.topProductos.length === 0 ? (
                <p className="mt-2 text-sm text-gris">
                  Todavía no hay ventas registradas.
                </p>
              ) : (
                <ol className="mt-3 space-y-2">
                  {productos.topProductos.map((p, i) => (
                    <li
                      key={p.nombre}
                      className="flex items-center justify-between gap-4 border-b border-linea pb-2 last:border-0 last:pb-0"
                    >
                      <span className="text-sm text-tinta">
                        <span className="mr-2 text-gris">{i + 1}.</span>
                        {p.nombre}
                      </span>
                      <span className="font-serif text-tinta">
                        {p.unidades}{" "}
                        <span className="text-xs font-normal text-gris">
                          uds.
                        </span>
                      </span>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </>
        )}
      </BloqueReporte>

      {/* 3) Pedidos / envíos */}
      <BloqueReporte
        titulo="Pedidos y envíos"
        subtitulo={
          pedidos ? `${pedidos.totalPedidos} pedidos en total.` : undefined
        }
      >
        {pedidos === null ? (
          <NoSePudo que="los pedidos" />
        ) : (
          <>
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
              <TarjetaMetrica
                etiqueta="Pedidos totales"
                valor={pedidos.totalPedidos}
                pie="Histórico de la tienda"
              />
              <TarjetaMetrica
                etiqueta="Pendientes por validar"
                valor={pedidos.porValidar}
                pie="Pagos esperando revisión"
                alerta={pedidos.porValidar > 0}
              />
              <TarjetaMetrica
                etiqueta="Enviados"
                valor={pedidos.enviados}
                pie="En camino al cliente"
              />
            </div>

            <div className="mt-5 rounded-md border border-linea bg-white p-6">
              <h3 className="font-serif text-base text-tinta">
                Pedidos por estado
              </h3>
              {desglosePedidos.length === 0 ? (
                <p className="mt-2 text-sm text-gris">
                  Todavía no hay pedidos.
                </p>
              ) : (
                <ul className="mt-3 flex flex-wrap gap-3">
                  {desglosePedidos.map(([estado, n]) => (
                    <li
                      key={estado}
                      className="flex items-center gap-2 rounded-sm border border-linea bg-crema px-3 py-2 text-sm"
                    >
                      <span className="text-gris">
                        {etiquetaEstado(estado)}
                      </span>
                      <span className="font-serif text-tinta">{n}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </>
        )}
      </BloqueReporte>

      {/* 4) Clientes */}
      <BloqueReporte titulo="Clientes">
        {clientes === null ? (
          <NoSePudo que="los clientes" />
        ) : (
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            <TarjetaMetrica
              etiqueta="Clientes registrados"
              valor={clientes.totalClientes}
              pie="Con cuenta en la tienda"
            />
            <TarjetaMetrica
              etiqueta="Clientes con pedidos"
              valor={clientes.conPedidos}
              pie="Al menos una compra asociada"
            />
          </div>
        )}
      </BloqueReporte>
    </div>
  );
}
