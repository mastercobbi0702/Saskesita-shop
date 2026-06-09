import Link from "next/link";

/** Columnas de enlaces del footer, replicando las maquetas. */
const COLUMNAS: { titulo: string; enlaces: { texto: string; href: string }[] }[] = [
  {
    titulo: "Tienda",
    enlaces: [
      { texto: "Figuras", href: "#" },
      { texto: "Peluches", href: "#" },
      { texto: "Blind box", href: "#" },
      { texto: "Preventas", href: "#" },
    ],
  },
  {
    titulo: "Ayuda",
    enlaces: [
      { texto: "Cómo comprar", href: "#" },
      { texto: "Envíos y pagos", href: "#" },
      { texto: "Preguntas frecuentes", href: "#" },
      { texto: "Contacto", href: "#" },
    ],
  },
  {
    titulo: "Legal",
    enlaces: [
      { texto: "Aviso de Privacidad", href: "#" },
      { texto: "Términos y condiciones", href: "#" },
      { texto: "Devoluciones", href: "#" },
    ],
  },
];

/**
 * Footer global de la tienda: columnas de enlaces, botón de WhatsApp,
 * métodos de pago y aviso de copyright. Reutilizable en todas las páginas.
 */
export default function Footer() {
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
            <p className="mt-[14px] max-w-[240px] text-[#9a9388]">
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
                    <Link href={enlace.href} className="transition-colors hover:text-dorado">
                      {enlace.texto}
                    </Link>
                  </li>
                ))}
              </ul>
              {/* Botón de WhatsApp bajo la columna Legal */}
              {columna.titulo === "Legal" && (
                <Link
                  href="#"
                  className="mt-3 inline-block rounded-[2px] bg-dorado px-[18px] py-[9px] text-[12.5px] tracking-[0.06em] text-white"
                >
                  💬 WhatsApp
                </Link>
              )}
            </div>
          ))}
        </div>

        {/* Barra inferior */}
        <div className="flex flex-wrap items-center justify-between gap-[14px] border-t border-[#45413B] pt-[22px] text-xs text-[#9a9388]">
          <span>© 2026 Saskesita · Acapulco, México</span>
          <span className="tracking-[0.1em]">💳  OXXO  ·  SPEI  ·  Mercado Pago</span>
        </div>
      </div>
    </footer>
  );
}
