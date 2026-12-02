import Link from "next/link";
import { requiereRol } from "@/lib/auth/roles";
import { metricasDashboard, UMBRAL_STOCK_BAJO } from "@/lib/datos/admin";
import { leerAlertasPanel } from "@/lib/datos/alertas-panel";
import { cargarTablero } from "@/lib/datos/tablero-admin";
import { createClient } from "@/lib/supabase/server";
import type { EstadoPedido } from "@/types/database";
import { etiquetaEstado } from "./_componentes/etiquetas";
import { Tablero } from "./_componentes/tablero";

/**
 * Dashboard del panel. Visible para todo el personal administrativo activo.
 * Tarjetas de métricas, las tareas de la fase 3 con semáforo (spec §8.3; la
 * fase 6 las moverá a «Hoy») y el desglose de pedidos por estado.
 */
export default async function PaginaDashboard() {
  const admin = await requiereRol(["administradora", "auxiliar", "almacen"]);
  const supabase = await createClient();
  const [m, alertas, secciones] = await Promise.all([
    metricasDashboard(),
    // Almacén no revisa cobros: alertas_panel le respondería ROL_INSUFICIENTE.
    admin.rol === "almacen" ? Promise.resolve(null) : leerAlertasPanel(),
    cargarTablero(supabase, admin.rol),
  ]);
  const porRevisar = alertas?.ok ? alertas.porRevisar : 0;

  const tarjetas = [
    {
      etiqueta: "Comprobantes por revisar",
      valor: porRevisar,
      pie: "Rondas esperando revisión",
      href: "/panel/validacion-pagos",
      alerta: porRevisar > 0,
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
  const desglose = (Object.entries(m.pedidosPorEstado) as [EstadoPedido, number][])
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1]);

  return (
    <div>
      <header className="mb-6">
        <h1 className="font-serif text-2xl text-tinta">Hola, {admin.nombre} 🌸</h1>
        <p className="mt-1 text-sm text-gris">Este es el resumen de tu tienda. Usa el menú lateral para navegar.</p>
      </header>

      {/* Tarjetas de métricas */}
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
        {tarjetas.map((t) => (
          <Link
            key={t.etiqueta}
            href={t.href}
            className="rounded-md border border-linea bg-white p-5 transition-colors hover:border-dorado"
          >
            <p className="text-xs uppercase tracking-wider text-gris">{t.etiqueta}</p>
            <p className={`mt-2 font-serif text-4xl ${t.alerta ? "text-rojo" : "text-tinta"}`}>{t.valor}</p>
            <p className="mt-1 text-xs text-gris">{t.pie}</p>
          </Link>
        ))}
      </div>

      {secciones.length > 0 ? <Tablero secciones={secciones} /> : null}

      {/* Desglose por estado */}
      <section className="mt-8 rounded-md border border-linea bg-white p-6">
        <h2 className="font-serif text-lg text-tinta">Pedidos por estado</h2>
        <p className="mb-4 mt-1 text-xs text-gris">{m.piezasTotales} piezas en inventario en total</p>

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
