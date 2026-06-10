import { ImageResponse } from "next/og";

/**
 * Imagen Open Graph de marca (la que se ve al compartir el enlace en redes
 * y mensajería). Fondo rosa pastel, logotipo tipográfico y tagline.
 * No usa fuentes externas: se apoya en las fuentes del sistema.
 */

export const alt = "Saskesita · Coleccionables japoneses";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: "#FBEAF0",
          fontFamily:
            'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
        }}
      >
        {/* Marco decorativo suave */}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            border: "4px solid #E484A8",
            borderRadius: 32,
            padding: "64px 96px",
            backgroundColor: "#FFFFFF",
            boxShadow: "0 24px 60px rgba(228,132,168,0.25)",
          }}
        >
          <div
            style={{
              fontSize: 92,
              fontWeight: 700,
              color: "#3A2F33",
              letterSpacing: "-0.02em",
            }}
          >
            Saskesita · サスケシタ
          </div>
          <div
            style={{
              marginTop: 24,
              fontSize: 40,
              color: "#E484A8",
              letterSpacing: "0.08em",
              textTransform: "uppercase",
            }}
          >
            Coleccionables japoneses
          </div>
        </div>
      </div>
    ),
    { ...size },
  );
}
