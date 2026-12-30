import type { Metadata, Viewport } from "next";
import Image from "next/image";
import { redirect } from "next/navigation";
import { obtenerUsuarioAdmin } from "@/lib/auth/roles";
import { puedeAcceder } from "@/lib/auth/permisos";
import { leerAlertasPanel } from "@/lib/datos/alertas-panel";
import { menuPara } from "@/lib/panel/menu";
import { createClient } from "@/lib/supabase/server";
import { BannerAlertas } from "./_componentes/banner-alertas";
import { BarraInferior } from "./_componentes/barra-inferior";
import { BotonCerrarSesion } from "./_componentes/boton-cerrar-sesion";
import { CajaBusqueda } from "./_componentes/caja-busqueda";
import { ConfirmacionesPanel } from "./_componentes/confirmacion";
import { NavPanel } from "./_componentes/nav-panel";
import { RefrescarAlVolver } from "./_componentes/refrescar-al-volver";

/** `env(safe-area-inset-bottom)` solo vale algo con `viewport-fit=cover` (iPhone). */
export const viewport: Viewport = { themeColor: "#fbeaf0", viewportFit: "cover" };

/** El contador «Por revisar» también va en el título de la pestaña (3i). */
export async function generateMetadata(): Promise<Metadata> {
  const admin = await obtenerUsuarioAdmin();
  const lectura = admin?.activo && admin.rol !== "almacen" ? await leerAlertasPanel() : null;
  const n = lectura?.ok ? lectura.porRevisar : 0;
  return { title: n > 0 ? `(${n}) Panel · Saskesita` : "Panel · Saskesita" };
}

/** Reembolsos y pagos de más por transferir: el contador del menú de la administradora. */
async function contarPorTransferir(): Promise<number> {
  const supabase = await createClient();
  const { count } = await supabase
    .from("compensaciones")
    .select("id", { count: "exact", head: true })
    .eq("estado", "por_transferir");
  return count ?? 0;
}

/** Conversaciones con mensajes de la clienta sin leer: el contador «Mensajes» (diseño 5.2). */
async function contarSinLeer(): Promise<number> {
  const supabase = await createClient();
  const { count, error } = await supabase
    .from("conversaciones")
    .select("id", { count: "exact", head: true })
    .not("tienda_sin_leer_desde", "is", null);
  return error ? 0 : (count ?? 0);
}

/**
 * Shell protegido del panel. A un usuario autenticado que NO es personal se le
 * manda a `/cuenta`, nunca a `/login` (el middleware lo regresaría al panel y se
 * formaría un bucle). Menú en 5 grupos en la computadora; en el celular, barra
 * inferior y «Más» (spec panel-hoy §2).
 */
export default async function LayoutPanel({ children }: { children: React.ReactNode }) {
  const admin = await obtenerUsuarioAdmin();

  if (!admin || !admin.activo) {
    redirect("/cuenta");
  }

  // Almacén no revisa cobros: alertas_panel le respondería ROL_INSUFICIENTE.
  const [alertas, porTransferir, sinLeer] = await Promise.all([
    admin.rol === "almacen" ? Promise.resolve(null) : leerAlertasPanel(),
    admin.rol === "administradora" ? contarPorTransferir() : Promise.resolve(0),
    admin.rol === "almacen" ? Promise.resolve(0) : contarSinLeer(),
  ]);
  const menu = menuPara(admin.rol, { porRevisar: alertas?.ok ? alertas.porRevisar : 0, porTransferir, sinLeer });

  return (
    <div className="flex min-h-screen flex-col bg-crema md:flex-row">
      <aside className="flex flex-col border-b border-linea bg-white md:w-60 md:border-b-0 md:border-r">
        <div className="flex items-center gap-3 border-b border-linea px-5 py-4 md:py-5">
          <Image src="/logo.png" alt="Saskesita" width={42} height={42} className="h-[42px] w-[42px] rounded-full" />
          <p className="text-xs text-gris">Panel de administración</p>
          {/* En el celular, rol y cerrar sesión a la derecha de la cabecera. */}
          <div className="ml-auto flex items-center gap-3 md:hidden">
            <span className="text-xs capitalize text-dorado-osc">{admin.rol}</span>
            <BotonCerrarSesion />
          </div>
        </div>

        {/* En el celular el menú vive en la barra inferior y en «Más». */}
        <div className="hidden md:flex md:flex-1 md:flex-col">
          <NavPanel grupos={menu.grupos} />
        </div>

        <div className="hidden border-t border-linea px-4 py-4 md:block">
          <p className="mb-1 text-sm text-tinta">{admin.nombre}</p>
          <p className="mb-3 text-xs capitalize text-dorado-osc">{admin.rol}</p>
          <BotonCerrarSesion />
        </div>
      </aside>

      <div className="flex flex-1 flex-col">
        {/* Parte 1 (0051): la caja de búsqueda va fuera de #contenido (las páginas tienen su propio role="search"). */}
        {puedeAcceder(admin.rol, "pedidos") ? (
          <div className="border-b border-linea bg-white px-5 py-3 md:px-8">
            <CajaBusqueda />
          </div>
        ) : null}
        <main id="contenido" tabIndex={-1} className="flex-1 px-5 pb-28 pt-6 md:px-8 md:py-8">
          {alertas ? <BannerAlertas lectura={alertas} /> : null}
          {children}
        </main>
      </div>

      <BarraInferior barra={menu.barra} mas={menu.mas} />
      <RefrescarAlVolver />
      <ConfirmacionesPanel />
    </div>
  );
}
