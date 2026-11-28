import type { MetadataRoute } from "next";

/**
 * robots.txt: permite el rastreo de toda la tienda pública y bloquea las
 * zonas privadas (panel de administración, cuenta del cliente y la API) y
 * las rutas transaccionales sin valor de búsqueda (checkout, carrito,
 * confirmación de pedido y favoritos). También bloquea las vistas del catálogo
 * que no deben rastrearse (búsqueda, orden, fabricante, disponibles y
 * combinaciones).
 */

const base =
  process.env.NEXT_PUBLIC_SITE_URL ?? "https://saskesitashop.com.mx";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/panel/",
        "/cuenta/",
        "/api/",
        "/checkout",
        "/carrito",
        "/confirmacion",
        "/favoritos",
        // Trampa de rastreo del catálogo (Sección 6 §2.5): búsquedas libres,
        // órdenes, fabricante, «en existencia» y cualquier combinación.
        "/catalogo?*&",
        "/catalogo?q=",
        "/catalogo?orden=",
        "/catalogo?fabricante=",
        "/catalogo?disponibles=",
      ],
    },
    sitemap: `${base}/sitemap.xml`,
  };
}
