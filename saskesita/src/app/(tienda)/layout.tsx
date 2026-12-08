import Header from "@/components/tienda/Header";
import Footer from "@/components/tienda/Footer";

/**
 * Marco de la tienda web (Sección 6 · E5): el encabezado y el pie viven aquí,
 * así persisten entre páginas (no se vuelven a montar ni desaparecen mientras
 * carga la siguiente). `#contenido` es el destino del skip-link del root
 * layout. Checkout, auth y panel quedan fuera de este grupo.
 */
export default function TiendaLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      <Header />
      <main id="contenido" tabIndex={-1} className="flex-1">
        {children}
      </main>
      <Footer />
    </>
  );
}
