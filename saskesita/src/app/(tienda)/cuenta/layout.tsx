import Image from "next/image";
import { redirect } from "next/navigation";
import Header from "@/components/tienda/Header";
import Footer from "@/components/tienda/Footer";
import { BotonCerrarSesion } from "@/app/panel/_componentes/boton-cerrar-sesion";
import { obtenerUsuario } from "@/lib/auth/session";
import { obtenerMiCliente } from "@/lib/datos/cuenta";
import { stickerPorClave } from "@/lib/stickers";
import { NavLateral } from "./_componentes/nav-lateral";

/**
 * Layout del área de cuenta del cliente: protege el acceso (redirige a /login
 * sin sesión), monta el Header global, un sidebar con datos del cliente y la
 * navegación, y el Footer. El contenido de cada sección va en {children}.
 */
export default async function CuentaLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const usuario = await obtenerUsuario();
  if (!usuario) redirect("/login");

  const cliente = await obtenerMiCliente();
  const nombre = cliente?.nombre?.trim() || "coleccionista";
  const correo = cliente?.email ?? usuario.email ?? "";

  return (
    <>
      <Header />

      <main id="contenido" tabIndex={-1} className="flex-1">
        <div className="mx-auto max-w-[1180px] px-7">
          {/* Encabezado de página */}
          <div className="px-0 pb-[6px] pt-[46px] text-center">
            <div className="text-[12px] uppercase tracking-[0.3em] text-dorado-osc">
              Mi cuenta
            </div>
          </div>

          {/* Layout de 2 columnas: sidebar + contenido */}
          <div className="grid items-start gap-9 pb-20 pt-[30px] md:grid-cols-[270px_1fr]">
            {/* SIDEBAR */}
            <aside className="overflow-hidden rounded-[16px] border border-linea bg-white">
              <div className="border-b border-linea px-6 py-[26px] text-center">
                {/* Avatar: sticker estable por usuario (mismo correo → mismo
                    sticker), en vez de un emoji genérico. */}
                <div className="mx-auto mb-3 flex h-16 w-16 items-center justify-center overflow-hidden rounded-full border border-dorado bg-gradient-to-b from-rosa-suave to-beige">
                  <Image
                    src={stickerPorClave(correo || nombre)}
                    alt=""
                    aria-hidden
                    width={64}
                    height={64}
                    className="h-[52px] w-[52px] object-contain"
                  />
                </div>
                <div className="font-serif text-[19px] text-tinta">
                  Hola, {nombre}
                </div>
                {correo ? (
                  <div className="mt-[2px] truncate text-[12.5px] text-gris">
                    {correo}
                  </div>
                ) : null}
              </div>

              <NavLateral />

              <div className="border-t border-linea px-6 py-4">
                <BotonCerrarSesion />
              </div>
            </aside>

            {/* CONTENIDO */}
            <section className="min-w-0">{children}</section>
          </div>
        </div>
      </main>

      <Footer />
    </>
  );
}
