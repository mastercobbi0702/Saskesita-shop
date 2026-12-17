"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { Producto } from "@/components/tienda/TarjetaProducto";
import type { RefrescoFavoritos } from "./refresco";

/**
 * Lista de deseos (favoritos) del cliente. Igual que el carrito, vive en el
 * navegador y persiste en localStorage (sin sesión ni backend). Guardamos una
 * "foto" del producto (los datos que muestra la tarjeta); al abrir /favoritos
 * se pone al día con la BD (`sincronizar`, B2 T12).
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
  /**
   * B2 T12 · CAT-08/6 · Pone la lista al día con la BD y devuelve cuántos quitó.
   * Recibe el cálculo (`fusionarFavoritos` con las tarjetas de hoy) en vez de
   * importarlo: así `refresco.ts` solo pesa en /favoritos, no en todas las
   * páginas que montan este contexto.
   */
  sincronizar: (aplicar: (actuales: Producto[]) => RefrescoFavoritos) => number;
}

const FavoritosContext = createContext<FavoritosValor | null>(null);

export function FavoritosProvider({ children }: { children: ReactNode }) {
  const [favoritos, setFavoritos] = useState<Producto[]>([]);
  const [cargado, setCargado] = useState(false);
  // Copia síncrona de `favoritos`: `sincronizar` calcula la lista nueva fuera del
  // updater de React y puede devolver cuántos quitó.
  const actual = useRef<Producto[]>([]);
  const fijar = useCallback((siguiente: Producto[]) => {
    actual.current = siguiente;
    setFavoritos(siguiente);
  }, []);

  // Cargar de localStorage al montar.
  useEffect(() => {
    try {
      const crudo = localStorage.getItem(CLAVE_STORAGE);
      if (crudo) {
        const datos = JSON.parse(crudo);
        if (Array.isArray(datos)) fijar(datos as Producto[]);
      }
    } catch {
      /* JSON inválido o storage no disponible: arranca vacío */
    }
    setCargado(true);
  }, [fijar]);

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

  const alternar = useCallback<FavoritosValor["alternar"]>(
    (producto) => {
      const prev = actual.current;
      fijar(
        prev.some((p) => p.id === producto.id)
          ? prev.filter((p) => p.id !== producto.id)
          : [producto, ...prev],
      );
    },
    [fijar],
  );

  const quitar = useCallback<FavoritosValor["quitar"]>(
    (id) => fijar(actual.current.filter((p) => p.id !== id)),
    [fijar],
  );

  const sincronizar = useCallback<FavoritosValor["sincronizar"]>(
    (aplicar) => {
      const r = aplicar(actual.current);
      fijar(r.favoritos);
      return r.quitados;
    },
    [fijar],
  );

  const valor = useMemo<FavoritosValor>(
    () => ({
      favoritos,
      cargado,
      conteo: favoritos.length,
      esFavorito,
      alternar,
      quitar,
      sincronizar,
    }),
    [favoritos, cargado, esFavorito, alternar, quitar, sincronizar],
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
