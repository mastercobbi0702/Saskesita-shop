import type { Metadata } from "next";
import Image from "next/image";
import { redirect } from "next/navigation";
import { obtenerUsuarioAdmin, seccionesPermitidas, type Seccion } from "@/lib/auth/roles";
import { leerAlertasPanel } from "@/lib/datos/alertas-panel";
import { BannerAlertas } from "./_componentes/banner-alertas";
import { BotonCerrarSesion } from "./_componentes/boton-cerrar-sesion";
import { NavPanel } from "./_componentes/nav-panel";

/**
 * Enlaces del menú lateral del panel, asociados a su sección para poder
 * filtrarlos según el rol del usuario. «Comprobantes» va en el 4.º lugar, el que
 * se ve sin desplazar en el menú móvil (spec §8).
 */
const ENLACES: { seccion: Seccion; etiqueta: string; href: string }[] = [
  { seccion: "dashboard", etiqueta: "Dashboard", href: "/panel" },
  { seccion: "inventario", etiqueta: "Inventario", href: "/panel/inventario" },
  { seccion: "pedidos", etiqueta: "Pedidos", href: "/panel/pedidos" },
  { seccion: "validacion_pagos", etiqueta: "Comprobantes", href: "/panel/validacion-pagos" },
  { seccion: "envios", etiqueta: "Envíos", href: "/panel/envios" },
  { seccion: "reembolsos", etiqueta: "Reembolsos y créditos", href: "/panel/reembolsos" },
  { seccion: "productos", etiqueta: "Productos", href: "/panel/productos" },
  { seccion: "preventas", etiqueta: "Preventas", href: "/panel/preventas" },
  { seccion: "categorias", etiqueta: "Categorías", href: "/panel/categorias" },
  // Sección 6 §2.9: mismo permiso que Categorías (solo administradora).
  { seccion: "categorias", etiqueta: "Series", href: "/panel/series" },
  { seccion: "categorias", etiqueta: "Fabricantes", href: "/panel/fabricantes" },
  { seccion: "clientes", etiqueta: "Clientes", href: "/panel/clientes" },
  { seccion: "boletin", etiqueta: "Boletín", href: "/panel/boletin" },
  { seccion: "cupones", etiqueta: "Cupones", href: "/panel/cupones" },
  { seccion: "reportes", etiqueta: "Reportes", href: "/panel/reportes" },
  { seccion: "configuracion", etiqueta: "Configuración", href: "/panel/configuracion" },
  { seccion: "legales", etiqueta: "Legales", href: "/panel/legales" },
];

/** El contador «Por revisar» también va en el título de la pestaña (spec §8). */
export async function generateMetadata(): Promise<Metadata> {
  const admin = await obtenerUsuarioAdmin();
  const lectura = admin?.activo && admin.rol !== "almacen" ? await leerAlertasPanel() : null;
  const n = lectura?.ok ? lectura.porRevisar : 0;
  return { title: n > 0 ? `(${n}) Panel · Saskesita` : "Panel · Saskesita" };
}

/**
 * Shell protegido del panel de administración.
 *
 * Verifica que haya sesión y que el usuario pertenezca a `usuarios_admin` y
 * esté activo. El middleware ya bloquea el acceso sin sesión; aquí se comprueba
 * además el rol/estado (defensa en capas). A un usuario autenticado que NO es
 * staff lo enviamos a su área de cuenta (`/cuenta`), NUNCA a `/login`: el
 * middleware regresaría al panel a cualquier autenticado que visite /login, y
 * se formaría un bucle infinito de redirecciones.
 */
export default async function LayoutPanel({ children }: { children: React.ReactNode }) {
  const admin = await obtenerUsuarioAdmin();

  if (!admin || !admin.activo) {
    redirect("/cuenta");
  }

  // Almacén no revisa cobros: alertas_panel le respondería ROL_INSUFICIENTE.
  const alertas = admin.rol === "almacen" ? null : await leerAlertasPanel();
  const porRevisar = alertas?.ok ? alertas.porRevisar : 0;

  const permitidas = seccionesPermitidas(admin.rol);
  // Solo etiquetas, destinos y contador viajan al Client Component de la nav.
  const enlacesNav = ENLACES.filter((e) => permitidas.includes(e.seccion)).map((e) => ({
    etiqueta: e.etiqueta,
    href: e.href,
    contador: e.seccion === "validacion_pagos" ? porRevisar : undefined,
  }));

  return (
    // En móvil se apila (barra superior + contenido); en md+ es sidebar lateral.
    <div className="flex min-h-screen flex-col bg-crema md:flex-row">
      <aside className="flex flex-col border-b border-linea bg-white md:w-60 md:border-b-0 md:border-r">
        <div className="flex items-center gap-3 border-b border-linea px-5 py-4 md:py-5">
          <Image src="/logo.png" alt="Saskesita" width={42} height={42} className="h-[42px] w-[42px] rounded-full" />
          <p className="text-xs text-gris">Panel de administración</p>
          {/* En móvil, nombre/rol y cerrar sesión a la derecha de la cabecera. */}
          <div className="ml-auto flex items-center gap-3 md:hidden">
            <span className="text-xs capitalize text-dorado-osc">{admin.rol}</span>
            <BotonCerrarSesion />
          </div>
        </div>

        <NavPanel enlaces={enlacesNav} />

        {/* Pie del sidebar: solo en escritorio (en móvil va en la cabecera). */}
        <div className="hidden border-t border-linea px-4 py-4 md:block">
          <p className="mb-1 text-sm text-tinta">{admin.nombre}</p>
          <p className="mb-3 text-xs capitalize text-dorado-osc">{admin.rol}</p>
          <BotonCerrarSesion />
        </div>
      </aside>

      <main id="contenido" tabIndex={-1} className="flex-1 px-5 py-6 md:px-8 md:py-8">
        {alertas ? <BannerAlertas lectura={alertas} /> : null}
        {children}
      </main>
    </div>
  );
}
