import Link from "next/link";
import { requiereRol } from "@/lib/auth/roles";
import { metricasDashboard, UMBRAL_STOCK_BAJO } from "@/lib/datos/admin";
import { etiquetaEstado } from "./_componentes/etiquetas";
import type { EstadoPedido } from "@/types/database";

/**
 * Dashboard del panel. Visible para todo el personal administrativo activo.
 * Muestra tarjetas de métricas con datos reales y un desglose de pedidos por
 * estado.
 */
export default async function PaginaDashboard() {
  const admin = await requiereRol(["administradora", "auxiliar", "almacen"]);
  const m = await metricasDashboard();

  const tarjetas = [
    {
      etiqueta: "Pedidos por validar",
      valor: m.porValidar,
      pie: "Pagos esperando revisión",
      href: "/panel/validacion-pagos",
    },
    {
      etiqueta: "Pedidos totales",
      valor: m.totalPedidos,
      pie: "Histórico de la tienda",
      href: "/panel/pedidos",
    },
    {
      etiqueta: "Productos activos",
      valor: m.productosActivos,
      pie: "Publicados en el catálogo",
      href: "/panel/productos",
    },
    {
      etiqueta: "Variantes con stock bajo",
      valor: m.stockBajo,
      pie: `Quedan ${UMBRAL_STOCK_BAJO} piezas o menos`,
      href: "/panel/inventario",
      alerta: m.stockBajo > 0,
    },
  ];

  // Estados con al menos un pedido, para el desglose.
  const desglose = (
    Object.entries(m.pedidosPorEstado) as [EstadoPedido, number][]
  )
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1]);

  return (
    <div>
      <header className="mb-6">
        <h1 className="font-serif text-2xl text-tinta">
          Hola, {admin.nombre} 🌸
        </h1>
        <p className="mt-1 text-sm text-gris">
          Este es el resumen de tu tienda. Usa el menú lateral para navegar.
        </p>
      </header>

      {/* Tarjetas de métricas */}
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
        {tarjetas.map((t) => (
          <Link
            key={t.etiqueta}
            href={t.href}
            className="rounded-md border border-linea bg-white p-5 transition-colors hover:border-dorado"
          >
            <p className="text-xs uppercase tracking-wider text-gris">
              {t.etiqueta}
            </p>
            <p
              className={`mt-2 font-serif text-4xl ${
                t.alerta ? "text-rojo" : "text-tinta"
              }`}
            >
              {t.valor}
            </p>
            <p className="mt-1 text-xs text-gris">{t.pie}</p>
          </Link>
        ))}
      </div>

      {/* Desglose por estado */}
      <section className="mt-8 rounded-md border border-linea bg-white p-6">
        <h2 className="font-serif text-lg text-tinta">Pedidos por estado</h2>
        <p className="mb-4 mt-1 text-xs text-gris">
          {m.piezasTotales} piezas en inventario en total
        </p>

        {desglose.length === 0 ? (
          <p className="text-sm text-gris">Todavía no hay pedidos.</p>
        ) : (
          <ul className="flex flex-wrap gap-3">
            {desglose.map(([estado, n]) => (
              <li
                key={estado}
                className="flex items-center gap-2 rounded-sm border border-linea bg-crema px-3 py-2 text-sm"
              >
                <span className="text-gris">{etiquetaEstado(estado)}</span>
                <span className="font-serif text-tinta">{n}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
