import Link from "next/link";
import { requiereRol } from "@/lib/auth/roles";
import { fechaHoraPanel } from "@/lib/comprobantes/revision";
import {
  listarDemandaAvisame,
  listarInventario,
  listarPaquetesPorVolver,
  UMBRAL_STOCK_BAJO,
  type MovimientoInventario,
} from "@/lib/datos/admin";
import { pesos } from "@/lib/formato";
import { textoNotaMovimiento } from "@/lib/panel/movimientos";
import Paginacion from "@/components/ui/Paginacion";
import { EncabezadoPanel } from "../_componentes/etiquetas";
import { PaquetePorVolver } from "../pedidos/[id]/_componentes/paquete-por-volver";
import { AjusteStock } from "./_componentes/ajuste-stock";

// Filas por página en el listado de inventario.
const POR_PAGINA = 25;

/**
 * Inventario: lista de variantes con su stock actual y ajuste rápido (+/-).
 * Resalta las variantes con stock bajo (≤ umbral). Inventario único: cada
 * cambio queda registrado como movimiento, y cada variante muestra sus últimos
 * movimientos (B4 T1). `?q=` busca por nombre del producto o SKU. Arriba,
 * los paquetes de pedidos cancelados en camino que faltan por volver (B4 T2):
 * el almacén registra ahí si volvieron.
 */

const MOTIVOS: Record<string, string> = {
  ajuste: "Ajuste",
  reabasto: "Reabasto",
  merma: "Merma",
  venta_bazar: "Venta en bazar",
  venta_web: "Venta en la tienda web",
};

function descripcionVariante(
  talla: string | null,
  color: string | null,
): string {
  const partes = [talla, color].filter(Boolean);
  return partes.length ? partes.join(" · ") : "Única";
}

export default async function PaginaInventario({
  searchParams,
}: {
  searchParams: Promise<{ pagina?: string; q?: string }>;
}) {
  const personal = await requiereRol(["administradora", "almacen"]);

  const sp = await searchParams;
  const pagina = Math.max(0, Number(sp.pagina ?? 0));
  const q = (sp.q ?? "").trim();

  const [{ filas, total, bajosTotal }, demanda, paquetes] = await Promise.all([
    listarInventario(pagina, POR_PAGINA, q),
    listarDemandaAvisame(),
    listarPaquetesPorVolver(),
  ]);

  return (
    <div>
      <EncabezadoPanel
        titulo="Inventario"
        subtitulo="Inventario único (web + bazares) · cada cambio queda registrado"
      />

      {/* B4 T2 (D11): cancelados en camino; el inventario se repone cuando el paquete vuelve. */}
      {paquetes.length > 0 ? (
        <section
          aria-labelledby="titulo-paquetes-por-volver"
          className="mb-6 rounded-md border border-linea bg-white p-5"
        >
          <h2 id="titulo-paquetes-por-volver" className="mb-1 font-serif text-[17px] text-tinta">
            Paquetes por volver
          </h2>
          <p className="mb-3 text-xs text-gris">
            {/* B5-bis T14, revisión (7.4): también la preventa que se canceló sola, con su paquete en camino. */}
            Pedidos que se cancelaron, o cuya preventa se canceló, con el paquete en camino. Sus piezas no se
            sumaron al inventario: cuando el paquete regrese, marca «Ya volvió» y vuelven a la venta.
          </p>
          <ul aria-label="Paquetes por volver" className="flex flex-col gap-4">
            {paquetes.map((p) => (
              <li key={p.pedidoId} className="border-b border-linea pb-4 last:border-0 last:pb-0">
                <p className="mb-2 text-sm text-tinta">
                  {personal.rol === "administradora" ? (
                    <Link href={`/panel/pedidos/${p.pedidoId}`} className="underline">
                      Pedido #{p.numero.replace(/^#+/, "")}
                    </Link>
                  ) : (
                    <>Pedido #{p.numero.replace(/^#+/, "")}</>
                  )}
                  <span className="text-xs text-gris">
                    {p.guia ? ` · guía ${p.guia}` : ""}
                    {p.canceladoEn ? ` · cancelado el ${fechaHoraPanel(p.canceladoEn)}` : ` · preventa cancelada el ${fechaHoraPanel(p.desde)}`}
                    {` · ${p.piezas} pieza(s) vuelven al inventario si regresa`}
                  </span>
                </p>
                <PaquetePorVolver pedidoId={p.pedidoId} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {/* «Avísame» (fase 4): qué pide la gente que no puede comprar. */}
      {demanda.length > 0 ? (
        <section
          aria-labelledby="titulo-demanda-avisame"
          className="mb-6 rounded-md border border-dorado/40 bg-[#fdf8ee] p-5"
        >
          <h2 id="titulo-demanda-avisame" className="mb-1 font-serif text-[17px] text-tinta">
            Gente esperando con «Avísame»
          </h2>
          <p className="mb-3 text-xs text-gris">
            Personas que pidieron aviso de algo agotado o lleno. Primero lo que tiene más gente sin avisar.
          </p>
          <ul className="flex flex-col gap-2">
            {demanda.map((d) => (
              <li
                key={`${d.tipo}-${d.objetivoId}`}
                className="flex flex-wrap items-baseline justify-between gap-3 border-b border-linea pb-2 last:border-0 last:pb-0"
              >
                <span className="text-sm text-tinta">
                  {d.producto}
                  {d.varianteDesc ? <span className="text-gris"> · {d.varianteDesc}</span> : null}
                  {d.tipo !== "reposicion" ? <span className="text-gris"> · preventa</span> : null}
                </span>
                <span className="text-xs text-gris">
                  <b className="font-serif text-[15px] text-dorado-osc">{d.enEspera}</b> esperando
                  {d.sinAvisar > 0 ? ` · ${d.sinAvisar} sin avisar` : ""}
                  {d.tipo === "reposicion"
                    ? d.disponible > 0
                      ? ` · ya hay ${d.disponible} disponibles`
                      : " · agotado"
                    : ""}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {bajosTotal > 0 ? (
        <p className="mb-5 rounded-sm border border-rojo/40 bg-[#fbedec] px-4 py-2 text-sm text-rojo">
          ⚠ {bajosTotal} variante(s) con stock bajo (≤ {UMBRAL_STOCK_BAJO}) en
          todo el inventario.
        </p>
      ) : null}

      <form
        method="get"
        action="/panel/inventario"
        role="search"
        className="mb-5 flex flex-wrap items-center gap-2"
      >
        <label htmlFor="buscar-inventario" className="text-xs text-gris">
          Buscar por nombre o SKU
        </label>
        <input
          id="buscar-inventario"
          type="search"
          name="q"
          defaultValue={q}
          maxLength={60}
          className="min-w-56 rounded-sm border border-linea bg-white px-3 py-1.5 text-sm text-tinta"
        />
        <button
          type="submit"
          className="rounded-sm border border-linea bg-white px-3 py-1.5 text-xs text-tinta hover:border-dorado"
        >
          Buscar
        </button>
        {q ? (
          <Link href="/panel/inventario" className="text-xs text-gris underline">
            Ver todo
          </Link>
        ) : null}
      </form>

      {filas.length === 0 ? (
        <div className="rounded-md border border-linea bg-white px-6 py-12 text-center">
          <p className="text-sm text-gris">
            {q ? `No hay variantes que coincidan con «${q}».` : "No hay variantes registradas."}
          </p>
        </div>
      ) : (
        <ul className="space-y-3">
          {filas.map((f) => {
            const bajo = f.stockActual <= UMBRAL_STOCK_BAJO;
            return (
              <li
                key={f.varianteId}
                className="rounded-md border border-linea bg-white p-5"
              >
                <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-tinta">{f.productoNombre}</p>
                    <p className="text-xs text-gris">
                      {descripcionVariante(f.talla, f.color)}
                      {f.sku ? ` · ${f.sku}` : ""}
                      {f.esPreventa ? " · Preventa" : ""}
                      {" · "}
                      {pesos(f.precio)}
                      {f.stockReservado > 0
                        ? ` · ${f.stockReservado} apartada(s) en pedidos abiertos`
                        : ""}
                    </p>
                  </div>
                  <div className="text-right">
                    <span className="text-xs uppercase tracking-wider text-gris">
                      Stock
                    </span>
                    <span
                      className={`ml-2 font-serif text-xl ${
                        bajo ? "text-rojo" : "text-tinta"
                      }`}
                    >
                      {f.stockActual}
                    </span>
                    {bajo ? (
                      <span className="ml-2 rounded-full border border-rojo/40 bg-[#fbedec] px-2 py-0.5 text-xs text-rojo">
                        Bajo
                      </span>
                    ) : null}
                  </div>
                </div>

                <AjusteStock
                  varianteId={f.varianteId}
                  stockInicial={f.stockActual}
                  apartadas={f.stockReservado}
                />

                <UltimosMovimientos movimientos={f.movimientos} />
              </li>
            );
          })}
        </ul>
      )}

      <Paginacion
        pagina={pagina}
        total={total}
        porPagina={POR_PAGINA}
        basePath="/panel/inventario"
        parametros={q ? { q } : {}}
      />
    </div>
  );
}

/**
 * Los últimos movimientos de la variante: fecha, cantidad, motivo, nota y quién. Las notas
 * internas de las RPC salen con su texto legible (B4 T11, `textoNotaMovimiento`).
 */
function UltimosMovimientos({ movimientos }: { movimientos: MovimientoInventario[] }) {
  if (movimientos.length === 0) {
    return <p className="mt-3 text-xs text-gris">Sin movimientos todavía.</p>;
  }
  return (
    <details className="mt-3 text-xs">
      <summary className="cursor-pointer text-gris">Últimos movimientos</summary>
      <ul aria-label="Últimos movimientos" className="mt-2 flex flex-col gap-1">
        {movimientos.map((m) => (
          <li key={m.id} className="flex flex-wrap gap-x-2 text-tinta">
            <span className="text-gris">{fechaHoraPanel(m.creadoEn)}</span>
            <b className={m.delta < 0 ? "text-rojo" : "text-verde"}>
              {m.delta > 0 ? `+${m.delta}` : m.delta}
            </b>
            <span>{MOTIVOS[m.motivo] ?? m.motivo}</span>
            {m.nota ? <span className="text-gris">· {textoNotaMovimiento(m.nota)}</span> : null}
            <span className="text-gris">· {m.quien ?? "Automático"}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}
