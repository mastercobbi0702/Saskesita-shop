import { requiereRol } from "@/lib/auth/roles";
import {
  listarDemandaEnEspera,
  listarInventario,
  UMBRAL_STOCK_BAJO,
} from "@/lib/datos/admin";
import { pesos } from "@/lib/formato";
import Paginacion from "@/components/ui/Paginacion";
import { EncabezadoPanel } from "../_componentes/etiquetas";
import { AjusteStock } from "./_componentes/ajuste-stock";

// Filas por página en el listado de inventario.
const POR_PAGINA = 25;

/**
 * Inventario: lista de variantes con su stock actual y ajuste rápido (+/-).
 * Resalta las variantes con stock bajo (≤ umbral). Inventario único: cada
 * cambio queda registrado como movimiento.
 */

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
  searchParams: Promise<{ pagina?: string }>;
}) {
  await requiereRol(["administradora", "almacen"]);

  const sp = await searchParams;
  const pagina = Math.max(0, Number(sp.pagina ?? 0));

  const [{ filas, total, bajosTotal }, demanda] = await Promise.all([
    listarInventario(pagina, POR_PAGINA),
    listarDemandaEnEspera(),
  ]);

  return (
    <div>
      <EncabezadoPanel
        titulo="Inventario"
        subtitulo="Inventario único (web + bazares) · cada cambio queda registrado"
      />

      {/* Demanda de lo AGOTADO: al agotarse, estos productos desaparecen del
          catálogo, así que esta lista es la única forma de ver qué pide la
          gente y decidir qué reabastecer primero.
          `aria-labelledby` nombra la sección con su propio título para que se
          exponga como landmark "region" y un lector de pantalla pueda saltar
          aquí directo (WCAG 1.3.1 / 2.4.1). */}
      {demanda.length > 0 ? (
        <section
          aria-labelledby="titulo-demanda-espera"
          className="mb-6 rounded-md border border-dorado/40 bg-[#fdf8ee] p-5"
        >
          <h2
            id="titulo-demanda-espera"
            className="mb-1 font-serif text-[17px] text-tinta"
          >
            Gente esperando reabastecimiento
          </h2>
          <p className="mb-3 text-xs text-gris">
            Personas que pidieron aviso en productos agotados. Ordenado por
            quienes aún no han sido avisados.
          </p>
          <ul className="flex flex-col gap-2">
            {demanda.map((d) => (
              <li
                key={d.varianteId}
                className="flex flex-wrap items-baseline justify-between gap-3 border-b border-linea pb-2 last:border-0 last:pb-0"
              >
                <span className="text-sm text-tinta">
                  {d.producto}
                  {d.varianteDesc ? (
                    <span className="text-gris"> · {d.varianteDesc}</span>
                  ) : null}
                </span>
                <span className="text-xs text-gris">
                  <b className="font-serif text-[15px] text-dorado-osc">
                    {d.enEspera}
                  </b>{" "}
                  esperando
                  {d.sinAvisar > 0 ? ` · ${d.sinAvisar} sin avisar` : ""}
                  {d.disponible > 0
                    ? ` · ya hay ${d.disponible} en stock`
                    : " · agotado"}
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

      {filas.length === 0 ? (
        <div className="rounded-md border border-linea bg-white px-6 py-12 text-center">
          <p className="text-sm text-gris">No hay variantes registradas.</p>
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
                />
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
      />
    </div>
  );
}
