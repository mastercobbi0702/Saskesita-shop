import Link from "next/link";
import Image from "next/image";
import { redirect } from "next/navigation";
import {
  obtenerUsuarioAdmin,
  seccionesPermitidas,
  type Seccion,
} from "@/lib/auth/roles";
import { BotonCerrarSesion } from "./_componentes/boton-cerrar-sesion";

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
  { seccion: "clientes", etiqueta: "Clientes", href: "/panel/clientes" },
  { seccion: "reportes", etiqueta: "Reportes", href: "/panel/reportes" },
  {
    seccion: "configuracion",
    etiqueta: "Configuración",
    href: "/panel/configuracion",
  },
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

  return (
    <div className="flex min-h-screen bg-crema">
      <aside className="flex w-60 flex-col border-r border-linea bg-white">
        <div className="flex items-center gap-3 border-b border-linea px-5 py-5">
          <Image
            src="/logo.png"
            alt="Saskesita"
            width={42}
            height={42}
            className="h-[42px] w-[42px] rounded-full"
          />
          <p className="text-xs text-gris">Panel de administración</p>
        </div>

        <nav className="flex flex-1 flex-col gap-1 px-3 py-4">
          {enlaces.map((enlace) => (
            <Link
              key={enlace.href}
              href={enlace.href}
              className="rounded-sm px-3 py-2 text-sm text-gris transition-colors hover:bg-rosa-suave hover:text-tinta"
            >
              {enlace.etiqueta}
            </Link>
          ))}
        </nav>

        <div className="border-t border-linea px-4 py-4">
          <p className="mb-1 text-sm text-tinta">{admin.nombre}</p>
          <p className="mb-3 text-xs capitalize text-dorado-osc">
            {admin.rol}
          </p>
          <BotonCerrarSesion />
        </div>
      </aside>

      <main className="flex-1 px-8 py-8">{children}</main>
    </div>
  );
}
