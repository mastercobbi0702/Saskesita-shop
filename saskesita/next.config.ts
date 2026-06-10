import type { NextConfig } from "next";

/**
 * Cabeceras de seguridad aplicadas a todas las rutas. Endurecen el navegador
 * contra clickjacking, sniffing de tipo MIME, fuga de referer y uso de APIs
 * potentes que la tienda no necesita. (HSTS ya lo añade Vercel; lo declaramos
 * también aquí para que viaje con el dominio propio y en cualquier hosting.)
 *
 * Nota: una Content-Security-Policy estricta se deja como paso posterior, porque
 * requiere nonces para los estilos/scripts de Next y debe probarse con cuidado.
 */
const cabecerasSeguridad = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), browsing-topics=()",
  },
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains; preload",
  },
];

const nextConfig: NextConfig = {
  images: {
    // Permite servir las imágenes de producto guardadas en Supabase Storage.
    remotePatterns: [
      {
        protocol: "https",
        hostname: "hnhregqfoosabkworvgt.supabase.co",
        pathname: "/storage/v1/object/public/**",
      },
    ],
  },
  async headers() {
    return [{ source: "/:path*", headers: cabecerasSeguridad }];
  },
};

export default nextConfig;
