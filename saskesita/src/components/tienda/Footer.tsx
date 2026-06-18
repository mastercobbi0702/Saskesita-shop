import Link from "next/link";
import { obtenerConfigCheckout } from "@/lib/datos/pedidos";
import { enlaceWhatsApp } from "@/lib/contacto";

/** Columnas de enlaces del footer, replicando las maquetas. */
const COLUMNAS: {
  titulo: string;
  enlaces: { texto: string; href: string }[];
}[] = [
  {
    titulo: "Tienda",
    enlaces: [
      { texto: "Figuras", href: "/catalogo?categoria=figuras" },
      { texto: "Peluches", href: "/catalogo?categoria=peluches" },
      { texto: "Blind box", href: "/catalogo" },
      { texto: "Preventas", href: "/catalogo?preventa=1" },
    ],
  },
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

/**
 * Footer global de la tienda: columnas de enlaces, botón de WhatsApp,
 * métodos de pago y aviso de copyright. Reutilizable en todas las páginas.
 * Server Component: lee el número de WhatsApp real de la configuración.
 */
export default async function Footer() {
  const config = await obtenerConfigCheckout();
  // null cuando el número no está configurado o es el marcador del seed: en ese
  // caso NO renderizamos el enlace (evitamos un wa.me muerto).
  const whatsappHref = enlaceWhatsApp(config.contacto?.whatsapp);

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
          </div>

          {/* Columnas de enlaces */}
          {COLUMNAS.map((columna) => (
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
                      href={enlace.href}
                      className="underline underline-offset-2 transition-colors hover:text-dorado"
                    >
                      {enlace.texto}
                    </Link>
                  </li>
                ))}
              </ul>
              {/* Botón de WhatsApp bajo la columna Legal (solo si hay número real) */}
              {columna.titulo === "Legal" && whatsappHref && (
                <a
                  href={whatsappHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-3 inline-block rounded-[2px] bg-dorado px-[18px] py-[9px] text-[12.5px] tracking-[0.06em] text-white"
                >
                  💬 WhatsApp
                </a>
              )}
            </div>
          ))}
        </div>

        {/* Barra inferior */}
        <div className="flex flex-wrap items-center justify-between gap-[14px] border-t border-[#45413B] pt-[22px] text-xs text-[#c3bbb0]">
          <span>© 2026 Saskesita · Acapulco, México</span>
          <span className="tracking-[0.1em]">
            💳 OXXO · SPEI · Mercado Pago
          </span>
        </div>
      </div>
    </footer>
  );
}
