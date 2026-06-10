"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { Producto } from "@/components/tienda/TarjetaProducto";

/**
 * Lista de deseos (favoritos) del cliente. Igual que el carrito, vive en el
 * navegador y persiste en localStorage (sin sesión ni backend). Guardamos una
 * "foto" del producto (los datos que muestra la tarjeta) para poder renderizar
 * la página /favoritos sin volver a consultar la base.
 */

const CLAVE_STORAGE = "saskesita_favoritos_v1";

interface FavoritosValor {
  /** Productos marcados como favoritos (foto para la tarjeta). */
  favoritos: Producto[];
  /** true cuando ya se leyó localStorage (evita parpadeos/hidratación). */
  cargado: boolean;
  /** Cantidad de favoritos. */
  conteo: number;
  /** ¿Está este producto en favoritos? */
  esFavorito: (id: string) => boolean;
  /** Agrega o quita el producto de favoritos según su estado actual. */
  alternar: (producto: Producto) => void;
  /** Quita un producto de favoritos. */
  quitar: (id: string) => void;
}

const FavoritosContext = createContext<FavoritosValor | null>(null);

export function FavoritosProvider({ children }: { children: ReactNode }) {
  const [favoritos, setFavoritos] = useState<Producto[]>([]);
  const [cargado, setCargado] = useState(false);

  // Cargar de localStorage al montar.
  useEffect(() => {
    try {
      const crudo = localStorage.getItem(CLAVE_STORAGE);
      if (crudo) {
        const datos = JSON.parse(crudo);
        if (Array.isArray(datos)) setFavoritos(datos as Producto[]);
      }
    } catch {
      /* JSON inválido o storage no disponible: arranca vacío */
    }
    setCargado(true);
  }, []);

  // Guardar en cada cambio (solo después de haber cargado).
  useEffect(() => {
    if (!cargado) return;
    try {
      localStorage.setItem(CLAVE_STORAGE, JSON.stringify(favoritos));
    } catch {
      /* storage lleno o no disponible */
    }
  }, [favoritos, cargado]);

  const esFavorito = useCallback(
    (id: string) => favoritos.some((p) => p.id === id),
    [favoritos],
  );

  const alternar = useCallback<FavoritosValor["alternar"]>((producto) => {
    setFavoritos((prev) =>
      prev.some((p) => p.id === producto.id)
        ? prev.filter((p) => p.id !== producto.id)
        : [producto, ...prev],
    );
  }, []);

  const quitar = useCallback<FavoritosValor["quitar"]>((id) => {
    setFavoritos((prev) => prev.filter((p) => p.id !== id));
  }, []);

  const valor = useMemo<FavoritosValor>(
    () => ({
      favoritos,
      cargado,
      conteo: favoritos.length,
      esFavorito,
      alternar,
      quitar,
    }),
    [favoritos, cargado, esFavorito, alternar, quitar],
  );

  return (
    <FavoritosContext.Provider value={valor}>
      {children}
    </FavoritosContext.Provider>
  );
}

/** Hook para consumir favoritos. Debe usarse dentro de <FavoritosProvider>. */
export function useFavoritos(): FavoritosValor {
  const ctx = useContext(FavoritosContext);
  if (!ctx) {
    throw new Error("useFavoritos debe usarse dentro de <FavoritosProvider>");
  }
  return ctx;
}
