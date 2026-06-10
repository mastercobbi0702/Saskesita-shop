"use client";

import { useEffect } from "react";

/**
 * Límite de error global: reemplaza al layout raíz cuando el error ocurre en
 * él. Debe definir sus propios `<html>` y `<body>`. Estilos en línea porque
 * este componente puede renderizarse sin el CSS de la aplicación.
 */
export default function GlobalError({
  error,
  reset,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  reset: () => void;
  unstable_retry?: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  const reintentar = () => (unstable_retry ?? reset)();

  return (
    <html lang="es">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: "#FBEAF0",
          color: "#3A2F33",
          fontFamily:
            'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
          padding: "24px",
        }}
      >
        <div style={{ maxWidth: 460, textAlign: "center" }}>
          <div style={{ fontSize: 72, lineHeight: 1 }} aria-hidden>
            🌸
          </div>
          <p
            style={{
              fontSize: 15,
              textTransform: "uppercase",
              letterSpacing: "0.18em",
              color: "#E484A8",
              margin: "16px 0 0",
            }}
          >
            Algo salió mal
          </p>
          <h1
            style={{
              fontSize: 30,
              fontWeight: 600,
              margin: "8px 0 16px",
            }}
          >
            Ups, ocurrió un error
          </h1>
          <p
            style={{
              fontSize: 15,
              lineHeight: 1.6,
              color: "#7A7177",
              margin: "0 0 32px",
            }}
          >
            Hubo un problema al cargar la tienda. Por favor, inténtalo de nuevo.
          </p>
          <button
            type="button"
            onClick={reintentar}
            style={{
              borderRadius: 9999,
              border: "1px solid #E484A8",
              backgroundColor: "#E484A8",
              color: "#FFFFFF",
              padding: "12px 24px",
              fontSize: 13.5,
              fontWeight: 600,
              textTransform: "uppercase",
              letterSpacing: "0.08em",
              cursor: "pointer",
            }}
          >
            Reintentar
          </button>
        </div>
      </body>
    </html>
  );
}
