import type { MetadataRoute } from "next";

/**
 * robots.txt: permite el rastreo de toda la tienda pública y bloquea las
 * zonas privadas (panel de administración, cuenta del cliente y la API) y
 * las rutas transaccionales sin valor de búsqueda (checkout, carrito,
 * confirmación de pedido y favoritos).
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
      ],
    },
    sitemap: `${base}/sitemap.xml`,
  };
}
