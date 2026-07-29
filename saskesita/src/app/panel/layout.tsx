import Image from "next/image";
import { redirect } from "next/navigation";
import {
  obtenerUsuarioAdmin,
  seccionesPermitidas,
  type Seccion,
} from "@/lib/auth/roles";
import { BotonCerrarSesion } from "./_componentes/boton-cerrar-sesion";
import { NavPanel } from "./_componentes/nav-panel";

/**
 * Enlaces del menú lateral del panel, asociados a su sección para poder
 * filtrarlos según el rol del usuario. El diseño completo del panel vive en
 * las maquetas `admin-*.html`; aquí basta una versión funcional.
 */
const ENLACES: { seccion: Seccion; etiqueta: string; href: string }[] = [
  { seccion: "dashboard", etiqueta: "Dashboard", href: "/panel" },
  { seccion: "inventario", etiqueta: "Inventario", href: "/panel/inventario" },
  { seccion: "pedidos", etiqueta: "Pedidos", href: "/panel/pedidos" },
  {
    seccion: "validacion_pagos",
    etiqueta: "Validación de pagos",
    href: "/panel/validacion-pagos",
  },
  { seccion: "envios", etiqueta: "Envíos", href: "/panel/envios" },
  { seccion: "productos", etiqueta: "Productos", href: "/panel/productos" },
  { seccion: "categorias", etiqueta: "Categorías", href: "/panel/categorias" },
  { seccion: "clientes", etiqueta: "Clientes", href: "/panel/clientes" },
  { seccion: "boletin", etiqueta: "Boletín", href: "/panel/boletin" },
  { seccion: "cupones", etiqueta: "Cupones", href: "/panel/cupones" },
  { seccion: "reportes", etiqueta: "Reportes", href: "/panel/reportes" },
  {
    seccion: "configuracion",
    etiqueta: "Configuración",
    href: "/panel/configuracion",
  },
  { seccion: "legales", etiqueta: "Legales", href: "/panel/legales" },
];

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
export default async function LayoutPanel({
  children,
}: {
  children: React.ReactNode;
}) {
  const admin = await obtenerUsuarioAdmin();

  if (!admin || !admin.activo) {
    redirect("/cuenta");
  }

  const permitidas = seccionesPermitidas(admin.rol);
  const enlaces = ENLACES.filter((e) => permitidas.includes(e.seccion));

  // Solo las etiquetas/hrefs viajan al Client Component de la nav.
  const enlacesNav = enlaces.map((e) => ({
    etiqueta: e.etiqueta,
    href: e.href,
  }));

  return (
    // En móvil se apila (barra superior + contenido); en md+ es sidebar lateral.
    <div className="flex min-h-screen flex-col bg-crema md:flex-row">
      <aside className="flex flex-col border-b border-linea bg-white md:w-60 md:border-b-0 md:border-r">
        <div className="flex items-center gap-3 border-b border-linea px-5 py-4 md:py-5">
          <Image
            src="/logo.png"
            alt="Saskesita"
            width={42}
            height={42}
            className="h-[42px] w-[42px] rounded-full"
          />
          <p className="text-xs text-gris">Panel de administración</p>
          {/* En móvil, nombre/rol y cerrar sesión a la derecha de la cabecera. */}
          <div className="ml-auto flex items-center gap-3 md:hidden">
            <span className="text-xs capitalize text-dorado-osc">
              {admin.rol}
            </span>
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

      <main id="contenido" tabIndex={-1} className="flex-1 px-5 py-6 md:px-8 md:py-8">{children}</main>
    </div>
  );
}
