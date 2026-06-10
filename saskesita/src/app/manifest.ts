import type { MetadataRoute } from "next";

/**
 * Manifiesto de aplicación web (PWA) de Saskesita: nombre, colores de marca
 * e iconos para que la tienda pueda instalarse en pantalla de inicio.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Saskesita",
    short_name: "Saskesita",
    description:
      "Coleccionables japoneses: figuras, blind box, peluches y más, directo de Japón a tu colección.",
    start_url: "/",
    display: "standalone",
    background_color: "#FBEAF0",
    theme_color: "#E484A8",
    icons: [
      {
        src: "/logo.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/logo.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/logo.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "maskable",
      },
      {
        src: "/logo.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
