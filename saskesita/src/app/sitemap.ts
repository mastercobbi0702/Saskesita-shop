import type { MetadataRoute } from "next";
import { PHASE_PRODUCTION_BUILD } from "next/constants";
import { listarProductos } from "@/lib/datos/catalogo";

/**
 * Mapa del sitio (sitemap.xml).
 *
 * Combina las rutas estáticas públicas con una entrada por cada producto
 * activo (`listarProductos` recorre todas las páginas de la búsqueda).
 *
 * Errores (Sección 6 §2.5): en tiempo de ejecución un error de datos LANZA y
 * el ISR conserva el sitemap anterior; nunca se publica uno sin productos.
 * Solo durante `next build` se atrapa, para no bloquear el despliegue.
 *
 * A propósito NO se incluyen URLs con querystring (p. ej.
 * `/catalogo?categoria=…`): el sitemap se queda con rutas limpias (la prueba
 * de SEO lo fija); los aterrizajes se descubren por los enlaces de la tienda.
 */

const base =
  process.env.NEXT_PUBLIC_SITE_URL ?? "https://saskesitashop.com.mx";

/** Rutas estáticas de la tienda, con su prioridad y frecuencia de cambio. */
const RUTAS_ESTATICAS: {
  ruta: string;
  prioridad: number;
  frecuencia: MetadataRoute.Sitemap[number]["changeFrequency"];
}[] = [
  { ruta: "/", prioridad: 1, frecuencia: "daily" },
  { ruta: "/catalogo", prioridad: 0.9, frecuencia: "daily" },
  // /login y /registro NO van en el sitemap: son páginas de sesión sin valor de
  // búsqueda (SEO). Siguen siendo accesibles, solo no se anuncian a Google.
  { ruta: "/ayuda", prioridad: 0.5, frecuencia: "monthly" },
  { ruta: "/contacto", prioridad: 0.5, frecuencia: "monthly" },
  { ruta: "/legal/aviso-privacidad", prioridad: 0.2, frecuencia: "yearly" },
  { ruta: "/legal/terminos", prioridad: 0.2, frecuencia: "yearly" },
  { ruta: "/legal/devoluciones", prioridad: 0.2, frecuencia: "yearly" },
];

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const ahora = new Date();

  const estaticas: MetadataRoute.Sitemap = RUTAS_ESTATICAS.map((r) => ({
    url: `${base}${r.ruta}`,
    lastModified: ahora,
    changeFrequency: r.frecuencia,
    priority: r.prioridad,
  }));

  // Fichas de producto (rutas limpias `/producto/[slug]`).
  const productos = await listarProductos().catch((e: unknown) => {
    if (process.env.NEXT_PHASE === PHASE_PRODUCTION_BUILD) return [];
    throw e;
  });

  const dinamicas: MetadataRoute.Sitemap = productos.map((producto) => ({
    url: `${base}${producto.href ?? "/"}`,
    lastModified: ahora,
    changeFrequency: "weekly" as const,
    priority: 0.7,
  }));

  return [...estaticas, ...dinamicas];
}
