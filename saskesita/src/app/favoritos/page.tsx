import type { Metadata } from "next";
import Header from "@/components/tienda/Header";
import Footer from "@/components/tienda/Footer";
import ListaFavoritos from "./_componentes/lista-favoritos";

export const metadata: Metadata = {
  title: "Mis favoritos · Saskesita",
  description: "Los coleccionables japoneses que guardaste para después.",
  // Lista personal del cliente: fuera del índice de los buscadores.
  robots: { index: false, follow: false },
};

export default function FavoritosPage() {
  return (
    <>
      <Header />
      <main id="contenido" tabIndex={-1} className="flex-1">
        <div className="mx-auto max-w-[1180px] px-7 py-10">
          <h1 className="mb-2 font-serif text-3xl text-tinta">Mis favoritos</h1>
          <p className="mb-8 text-sm text-gris">
            Los coleccionables que guardaste con ♡.
          </p>
          <ListaFavoritos />
        </div>
      </main>
      <Footer />
    </>
  );
}
