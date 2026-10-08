import type { MetadataRoute } from "next";
import { listarProductos } from "@/lib/datos/catalogo";

/**
 * Mapa del sitio (sitemap.xml).
 *
 * Combina las rutas estáticas públicas con una entrada por cada producto
 * activo. Si la lectura de datos falla, se degrada con elegancia devolviendo
 * únicamente las rutas estáticas.
 *
 * A propósito NO se incluyen URLs con querystring (p. ej.
 * `/catalogo?categoria=…`): son vistas filtradas de la misma página y
 * canonicalizan hacia `/catalogo`, así que listarlas en el sitemap solo
 * genera señales contradictorias (duplicados) para los buscadores.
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

  // Fichas de producto (rutas limpias `/producto/[slug]`); cualquier fallo se
  // ignora de forma controlada para no romper la generación del sitemap.
  const productos = await listarProductos().catch(() => []);

  const dinamicas: MetadataRoute.Sitemap = productos.map((producto) => ({
    url: `${base}${producto.href ?? "/"}`,
    lastModified: ahora,
    changeFrequency: "weekly" as const,
    priority: 0.7,
  }));

  return [...estaticas, ...dinamicas];
}
