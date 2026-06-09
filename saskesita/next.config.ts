import type { NextConfig } from "next";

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
};

export default nextConfig;
