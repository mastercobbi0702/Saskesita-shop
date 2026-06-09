import { requiereRol } from "@/lib/auth/roles";
import { listarInventario, UMBRAL_STOCK_BAJO } from "@/lib/datos/admin";
import { pesos } from "@/lib/formato";
import { EncabezadoPanel } from "../_componentes/etiquetas";
import { AjusteStock } from "./_componentes/ajuste-stock";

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

export default async function PaginaInventario() {
  await requiereRol(["administradora", "almacen"]);

  const filas = await listarInventario();
  const bajas = filas.filter((f) => f.stockActual <= UMBRAL_STOCK_BAJO).length;

  return (
    <div>
      <EncabezadoPanel
        titulo="Inventario"
        subtitulo="Inventario único (web + bazares) · cada cambio queda registrado"
      />

      {bajas > 0 ? (
        <p className="mb-5 rounded-sm border border-rojo/40 bg-[#fbedec] px-4 py-2 text-sm text-rojo">
          ⚠ {bajas} variante(s) con stock bajo (≤ {UMBRAL_STOCK_BAJO}).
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
    </div>
  );
}
