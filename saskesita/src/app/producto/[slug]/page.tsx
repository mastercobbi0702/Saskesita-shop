import Link from "next/link";
import { notFound } from "next/navigation";
import Header from "@/components/tienda/Header";
import Footer from "@/components/tienda/Footer";
import TarjetaProducto from "@/components/tienda/TarjetaProducto";
import Etiqueta from "@/components/ui/Etiqueta";
import {
  obtenerProductoPorSlug,
  listarProductos,
  formatearPrecio,
} from "@/lib/datos/catalogo";

function distintos(valores: (string | null)[]): string[] {
  return [...new Set(valores.filter((v): v is string => !!v))];
}

export default async function ProductoPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const producto = await obtenerProductoPorSlug(slug);
  if (!producto) notFound();

  const precios = producto.variantes.map((v) => v.precio);
  const precioMin = precios.length ? Math.min(...precios) : producto.precioBase;
  const precioMax = precios.length ? Math.max(...precios) : producto.precioBase;
  const precioTexto =
    precioMin === precioMax
      ? `$${formatearPrecio(precioMin)}`
      : `$${formatearPrecio(precioMin)} – $${formatearPrecio(precioMax)}`;

  const tallas = distintos(producto.variantes.map((v) => v.talla));
  const colores = distintos(producto.variantes.map((v) => v.color));
  const agotado = producto.stockTotal <= 0 && !producto.esPreventa;

  const anticipoMonto =
    producto.esPreventa && producto.anticipoPct
      ? (precioMin * producto.anticipoPct) / 100
      : 0;

  // Relacionados de la misma categoría (excluye el actual).
  const relacionados = producto.categoriaSlug
    ? (await listarProductos({ categoria: producto.categoriaSlug }))
        .filter((p) => p.href !== `/producto/${slug}`)
        .slice(0, 4)
    : [];

  return (
    <>
      <Header />

      <main className="flex-1">
        <div className="mx-auto max-w-[1180px] px-7">
          {/* Migas */}
          <div className="py-[22px] text-[12.5px] tracking-[0.04em] text-gris">
            <Link href="/" className="hover:text-dorado">
              Inicio
            </Link>{" "}
            /{" "}
            <Link
              href={`/catalogo?categoria=${producto.categoriaSlug ?? ""}`}
              className="hover:text-dorado"
            >
              {producto.categoriaNombre}
            </Link>{" "}
            / {producto.nombre}
          </div>

          {/* Producto */}
          <div className="grid grid-cols-1 gap-[54px] pb-[70px] md:grid-cols-[1.05fr_0.95fr]">
            {/* Galería */}
            <div>
              <div className="relative flex aspect-square items-center justify-center rounded-[12px] border border-linea bg-gradient-to-b from-crema to-beige text-[170px]">
                <span className="absolute inset-[18px] rounded-[8px] border border-[rgba(201,168,106,0.5)]" />
                {producto.emoji}
              </div>
            </div>

            {/* Información */}
            <div>
              <div className="text-[12px] uppercase tracking-[0.22em] text-gris">
                {producto.categoriaNombre}
              </div>
              <h1 className="mb-3 mt-[10px] font-serif text-[38px] font-semibold leading-[1.15]">
                {producto.nombre}
              </h1>

              <div className="mb-[6px] mt-[22px] flex items-center gap-4">
                <span className="font-serif text-[32px]">{precioTexto}</span>
                {producto.esPreventa && <Etiqueta />}
              </div>

              <div className="my-[22px] h-px bg-linea" />

              {/* Tallas */}
              {tallas.length > 0 && (
                <div className="mb-[22px]">
                  <div className="mb-[10px] text-[12.5px] uppercase tracking-[0.14em] text-gris">
                    Talla
                  </div>
                  <div className="flex flex-wrap gap-[10px]">
                    {tallas.map((t) => (
                      <span
                        key={t}
                        className="min-w-[46px] rounded-[2px] border border-linea bg-white px-4 py-[10px] text-center text-sm"
                      >
                        {t}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* Colores */}
              {colores.length > 0 && (
                <div className="mb-[22px]">
                  <div className="mb-[10px] text-[12.5px] uppercase tracking-[0.14em] text-gris">
                    Color
                  </div>
                  <div className="flex flex-wrap gap-[10px]">
                    {colores.map((c) => (
                      <span
                        key={c}
                        className="rounded-[2px] border border-linea bg-white px-4 py-[10px] text-sm capitalize"
                      >
                        {c}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* Disponibilidad */}
              <div className="mb-[6px] text-[13.5px] text-gris">
                Disponibilidad:{" "}
                {agotado ? (
                  <b className="text-rojo">Agotado</b>
                ) : producto.esPreventa ? (
                  <b className="text-dorado-osc">En preventa</b>
                ) : (
                  <b className="text-verde">{producto.stockTotal} piezas</b>
                )}
              </div>

              {/* Bloque de preventa */}
              {producto.esPreventa && (
                <div className="my-[18px] rounded-[3px] border border-[#E6CDD4] bg-rosa-suave p-[16px_18px] text-sm">
                  <div className="mb-1 font-serif text-[16px]">🎎 Producto en preventa</div>
                  {producto.fechaEstimada && (
                    <>
                      Llega aprox.{" "}
                      <b>
                        {new Date(producto.fechaEstimada).toLocaleDateString("es-MX", {
                          day: "numeric",
                          month: "long",
                        })}
                      </b>
                      .{" "}
                    </>
                  )}
                  {producto.anticipoPct && (
                    <>
                      Apártala con un anticipo del{" "}
                      <span className="font-semibold text-dorado-osc">
                        {producto.anticipoPct}% = ${formatearPrecio(anticipoMonto)}
                      </span>
                      ; el saldo lo liquidas cuando te avisemos su llegada (7 días).
                    </>
                  )}
                </div>
              )}

              {/* CTA */}
              <div className="mb-[14px] mt-5 flex gap-[14px]">
                <button
                  disabled={agotado}
                  className="flex-1 rounded-[2px] border border-tinta bg-tinta px-5 py-[15px] text-[13.5px] uppercase tracking-[0.12em] text-crema transition-colors hover:bg-black disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {agotado
                    ? "Agotado"
                    : producto.esPreventa
                      ? "Reservar con anticipo"
                      : "Agregar al carrito"}
                </button>
              </div>
              <a
                href="https://wa.me/527440000000"
                className="inline-block border-b border-dorado pb-[3px] text-[13px] tracking-[0.08em] text-dorado-osc hover:border-tinta hover:text-tinta"
              >
                💬 Preguntar por WhatsApp
              </a>

              {/* Meta */}
              <div className="mt-[26px] flex flex-col gap-[7px] text-[13px] text-gris">
                <span>✦ Envío a todo México (Estafeta, FedEx, Correos)</span>
                <span>✦ Pago seguro: tarjeta, MSI, OXXO, SPEI o transferencia</span>
                <span>✦ Pieza original importada de Japón</span>
              </div>
            </div>
          </div>

          {/* Descripción */}
          {producto.descripcion && (
            <div className="border-t border-linea py-8">
              <h2 className="mb-4 font-serif text-[18px]">Descripción</h2>
              <p className="max-w-[760px] text-[#4a463f]">{producto.descripcion}</p>
            </div>
          )}
        </div>

        {/* Relacionados */}
        {relacionados.length > 0 && (
          <div className="mx-auto max-w-[1180px] px-7 pb-20 pt-6">
            <div className="mb-9 text-center">
              <div className="text-[12px] uppercase tracking-[0.3em] text-dorado-osc">
                También te puede gustar
              </div>
              <h2 className="mt-2 font-serif text-[30px] font-medium italic">
                Productos relacionados
              </h2>
              <div className="mx-auto mt-[14px] h-px w-[54px] bg-dorado" />
            </div>
            <div className="grid grid-cols-2 gap-[26px] md:grid-cols-4">
              {relacionados.map((p) => (
                <TarjetaProducto key={p.id} producto={p} />
              ))}
            </div>
          </div>
        )}
      </main>

      <Footer />
    </>
  );
}
