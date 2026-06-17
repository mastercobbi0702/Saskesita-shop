import type { MetadataRoute } from "next";
import { listarProductos, obtenerCategorias } from "@/lib/datos/catalogo";

/**
 * Mapa del sitio (sitemap.xml).
 *
 * Combina las rutas estáticas públicas con una entrada por cada producto
 * activo y por cada categoría del catálogo. Si la lectura de datos falla,
 * se degrada con elegancia devolviendo únicamente las rutas estáticas.
 */

const base =
  process.env.NEXT_PUBLIC_SITE_URL ?? "https://saskesita-shop.vercel.app";

/** Rutas estáticas de la tienda, con su prioridad y frecuencia de cambio. */
const RUTAS_ESTATICAS: {
  ruta: string;
  prioridad: number;
  frecuencia: MetadataRoute.Sitemap[number]["changeFrequency"];
}[] = [
  { ruta: "/", prioridad: 1, frecuencia: "daily" },
  { ruta: "/catalogo", prioridad: 0.9, frecuencia: "daily" },
  { ruta: "/login", prioridad: 0.3, frecuencia: "yearly" },
  { ruta: "/registro", prioridad: 0.3, frecuencia: "yearly" },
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

  // Productos y categorías se leen en paralelo; cualquier fallo se ignora
  // de forma controlada para no romper la generación del sitemap.
  const [productos, categorias] = await Promise.all([
    listarProductos().catch(() => []),
    obtenerCategorias().catch(() => []),
  ]);

  const dinamicas: MetadataRoute.Sitemap = [
    ...productos.map((producto) => ({
      url: `${base}${producto.href ?? "/"}`,
      lastModified: ahora,
      changeFrequency: "weekly" as const,
      priority: 0.7,
    })),
    ...categorias.map((categoria) => ({
      url: `${base}/catalogo?categoria=${categoria.slug}`,
      lastModified: ahora,
      changeFrequency: "weekly" as const,
      priority: 0.6,
    })),
  ];

  return [...estaticas, ...dinamicas];
}
