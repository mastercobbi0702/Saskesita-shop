import Link from "next/link";
import { obtenerConfigCheckout } from "@/lib/datos/config-publica";
import { obtenerCategorias } from "@/lib/datos/catalogo";
import { capturarError } from "@/lib/observabilidad";
import { enlaceWhatsApp } from "@/lib/contacto";
import { mercadoPagoActivo } from "@/lib/pagos/mercadopago";
import { FormularioBoletin } from "@/components/tienda/FormularioBoletin";
import SellosPago from "@/components/tienda/SellosPago";
import BotonPreferenciasCookies from "@/components/tienda/BotonPreferenciasCookies";
import { AvisoSimplificado } from "@/components/legal/AvisoSimplificado";
import { QuienTeVende } from "@/components/legal/QuienTeVende";
import Icono from "@/components/ui/Icono";

/** Columnas de enlaces del footer, replicando las maquetas. */
const COLUMNAS: {
  titulo: string;
  enlaces: { texto: string; href: string }[];
}[] = [
  {
    titulo: "Ayuda",
    enlaces: [
      { texto: "Cómo comprar", href: "/ayuda" },
      { texto: "Envíos y pagos", href: "/ayuda" },
      { texto: "Preguntas frecuentes", href: "/ayuda" },
      { texto: "Contacto", href: "/contacto" },
    ],
  },
  {
    titulo: "Legal",
    enlaces: [
      { texto: "Aviso de Privacidad", href: "/legal/aviso-privacidad" },
      { texto: "Términos y condiciones", href: "/legal/terminos" },
      { texto: "Devoluciones", href: "/legal/devoluciones" },
    ],
  },
];

/** Devuelve la URL solo si es http(s); si no, null (evita enlaces muertos o
 *  esquemas peligrosos como `javascript:`). */
function enlaceWeb(url?: string): string | null {
  const u = url?.trim();
  if (!u) return null;
  return /^https?:\/\//i.test(u) ? u : null;
}

/**
 * Footer global de la tienda: columnas de enlaces, redes sociales,
 * métodos de pago y aviso de copyright. Reutilizable en todas las páginas.
 * Server Component: lee los datos de contacto/redes reales de la configuración.
 */
export default async function Footer() {
  // Configuración y categorías en paralelo (las dos cacheadas y deduplicadas
  // con cache() en el mismo request que el Header).
  const [config, categorias] = await Promise.all([
    obtenerConfigCheckout(),
    obtenerCategorias().catch((e: unknown) => {
      capturarError("pie.categorias", e);
      return [];
    }),
  ]);
  // null cuando el número no está configurado o es el marcador del seed: en ese
  // caso NO renderizamos el enlace (evitamos un wa.me muerto).
  const whatsappHref = enlaceWhatsApp(config.contacto?.whatsapp);
  // Redes sociales (config-driven). Solo enlazamos URLs http(s) reales.
  const facebookHref = enlaceWeb(config.contacto?.facebook);
  const instagramHref = enlaceWeb(config.contacto?.instagram);

  // Columna "Tienda" dinámica: primeras categorías activas + Preventas.
  const columnas = [
    {
      titulo: "Tienda",
      enlaces: [
        ...categorias.slice(0, 4).map((c) => ({
          texto: c.nombre,
          href: `/catalogo?categoria=${c.slug}`,
        })),
        { texto: "Preventas", href: "/catalogo?preventa=1" },
      ],
    },
    ...COLUMNAS,
  ];

  return (
    <footer className="bg-tinta py-[56px] pb-7 text-[13.5px] text-[#D9D1C6]">
      <div className="mx-auto max-w-[1180px] px-7">
        <div className="mb-10 grid grid-cols-1 gap-[30px] md:grid-cols-[1.4fr_1fr_1fr_1fr]">
          {/* Marca */}
          <div>
            <div className="font-serif text-2xl text-[#F4ECE0]">saskesita</div>
            <div className="mt-1 text-[10px] tracking-[0.4em] text-dorado">
              サスケシタ
            </div>
            <p className="mt-[14px] max-w-[240px] text-[#c3bbb0]">
              Coleccionables japoneses con todo el cariño, desde Acapulco para
              todo México.
            </p>

            {/* Boletín (newsletter): captación de correos. Solo con la tienda
                encendida (S21; B6 T3): antes no hay Aviso de privacidad nuevo
                que citar en el aviso corto, y la acción tampoco da de alta. */}
            {config.pedidoConfiableActivo ? (
              <div className="mt-6 max-w-[270px]">
                <h5 className="mb-1 font-serif text-[15px] font-medium text-[#F4ECE0]">
                  Boletín
                </h5>
                <p className="mb-3 text-[12.5px] text-[#c3bbb0]">
                  Novedades, preventas y ofertas en tu correo.
                </p>
                <FormularioBoletin
                  aviso={
                    <AvisoSimplificado
                      contexto="boletin"
                      activo
                      responsable={config.proveedor?.nombre_comercial}
                      className="text-[11.5px] text-[#c3bbb0]"
                    />
                  }
                />
              </div>
            ) : null}
          </div>

          {/* Columnas de enlaces */}
          {columnas.map((columna) => (
            <div key={columna.titulo}>
              <h5 className="mb-[14px] font-serif text-[15px] font-medium text-[#F4ECE0]">
                {columna.titulo}
              </h5>
              <ul>
                {columna.enlaces.map((enlace) => (
                  <li key={enlace.texto} className="mb-[9px]">
                    {/* WCAG 2.2 · A11Y-06: los enlaces de texto del footer no
                        deben distinguirse solo por color. Llevan subrayado
                        permanente (con leve separación) para ser perceptibles
                        sin depender del contraste de color. */}
                    <Link
                      prefetch={false}
                      href={enlace.href}
                      className="underline underline-offset-2 transition-colors hover:text-dorado"
                    >
                      {enlace.texto}
                    </Link>
                  </li>
                ))}
                {/* B6 T5 (E/P-08; Aviso §6 y §7): cambiar la decisión de
                    cookies vuelve a mostrar el aviso de cookies. */}
                {columna.titulo === "Legal" && (
                  <li className="mb-[9px]">
                    <BotonPreferenciasCookies />
                  </li>
                )}
              </ul>
              {/* Redes sociales bajo la columna Legal (cada enlace solo si está
                  configurado en el panel → Configuración → Contacto). */}
              {columna.titulo === "Legal" &&
                (facebookHref || instagramHref || whatsappHref) && (
                  <div className="mt-4">
                    <h5 className="mb-[12px] font-serif text-[15px] font-medium text-[#F4ECE0]">
                      Síguenos
                    </h5>
                    <div className="flex items-center gap-4">
                      {facebookHref && (
                        <a
                          href={facebookHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label="Facebook de Saskesita"
                          className="text-[#c3bbb0] transition-colors hover:text-dorado"
                        >
                          <svg
                            viewBox="0 0 24 24"
                            fill="currentColor"
                            className="h-6 w-6"
                            aria-hidden="true"
                          >
                            <path d="M22 12c0-5.523-4.477-10-10-10S2 6.477 2 12c0 4.991 3.657 9.128 8.438 9.878v-6.987H7.898v-2.89h2.54V9.797c0-2.507 1.492-3.89 3.777-3.89 1.094 0 2.238.195 2.238.195v2.46h-1.26c-1.243 0-1.63.771-1.63 1.562V12h2.773l-.443 2.89h-2.33v6.988C18.343 21.128 22 16.991 22 12z" />
                          </svg>
                        </a>
                      )}
                      {instagramHref && (
                        <a
                          href={instagramHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label="Instagram de Saskesita"
                          className="text-[#c3bbb0] transition-colors hover:text-dorado"
                        >
                          <svg
                            viewBox="0 0 24 24"
                            fill="currentColor"
                            className="h-6 w-6"
                            aria-hidden="true"
                          >
                            <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zM12 0C8.741 0 8.333.014 7.053.072 2.695.272.273 2.69.073 7.052.014 8.333 0 8.741 0 12c0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98C8.333 23.986 8.741 24 12 24c3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98C15.668.014 15.259 0 12 0zm0 5.838a6.162 6.162 0 100 12.324 6.162 6.162 0 000-12.324zM12 16a4 4 0 110-8 4 4 0 010 8zm6.406-11.845a1.44 1.44 0 100 2.881 1.44 1.44 0 000-2.881z" />
                          </svg>
                        </a>
                      )}
                      {whatsappHref && (
                        <a
                          href={whatsappHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label="WhatsApp de Saskesita"
                          className="text-[#c3bbb0] transition-colors hover:text-dorado"
                        >
                          <svg
                            viewBox="0 0 24 24"
                            fill="currentColor"
                            className="h-6 w-6"
                            aria-hidden="true"
                          >
                            <path d="M.057 24l1.687-6.163a11.867 11.867 0 01-1.587-5.945C.16 5.335 5.495 0 12.05 0a11.817 11.817 0 018.413 3.488 11.824 11.824 0 013.48 8.414c-.003 6.557-5.338 11.892-11.893 11.892a11.9 11.9 0 01-5.688-1.448L.057 24zm6.597-3.807c1.676.995 3.276 1.591 5.392 1.592 5.448 0 9.886-4.434 9.889-9.885.002-5.462-4.415-9.89-9.881-9.892-5.452 0-9.887 4.434-9.889 9.884a9.86 9.86 0 001.51 5.26l-.999 3.648 3.978-1.715zm11.387-5.464c-.074-.124-.272-.198-.57-.347-.297-.149-1.758-.868-2.031-.967-.272-.099-.47-.149-.669.149-.198.297-.768.967-.941 1.165-.173.198-.347.223-.644.074-.297-.149-1.255-.462-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.297-.347.446-.521.151-.172.2-.296.3-.495.099-.198.05-.372-.025-.521-.075-.148-.669-1.611-.916-2.206-.242-.579-.487-.501-.669-.51l-.57-.01c-.198 0-.52.074-.792.372s-1.04 1.016-1.04 2.479 1.065 2.876 1.213 3.074c.149.198 2.095 3.2 5.076 4.487.709.306 1.263.489 1.694.626.712.226 1.36.194 1.872.118.571-.085 1.758-.719 2.006-1.413.248-.695.248-1.29.173-1.414z" />
                          </svg>
                        </a>
                      )}
                    </div>
                  </div>
                )}
            </div>
          ))}
        </div>

        {/* Barra inferior */}
        <div className="flex flex-wrap items-center justify-between gap-[14px] border-t border-[#45413B] pt-[22px] text-xs text-[#c3bbb0]">
          <QuienTeVende config={config} className="w-full text-xs text-[#c3bbb0]" />
          <span>© 2026 Saskesita · Acapulco, México</span>
          {/* Sellos de pago (mismos SVG que el checkout, heredan este gris). */}
          <span className="flex items-center gap-2">
            <Icono nombre="tarjeta" />
            <SellosPago mpActivo={mercadoPagoActivo(config)} />
          </span>
        </div>
      </div>
    </footer>
  );
}
