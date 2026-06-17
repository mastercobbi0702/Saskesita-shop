import type { MetadataRoute } from "next";

/**
 * robots.txt: permite el rastreo de toda la tienda pública y bloquea las
 * zonas privadas (panel de administración, cuenta del cliente y la API).
 */

const base =
  process.env.NEXT_PUBLIC_SITE_URL ?? "https://saskesita-shop.vercel.app";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/panel/", "/cuenta/", "/api/"],
    },
    sitemap: `${base}/sitemap.xml`,
  };
}
