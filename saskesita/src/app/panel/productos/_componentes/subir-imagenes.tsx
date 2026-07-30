"use client";

import { useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";

/**
 * Subida de imágenes de producto al bucket `productos` de Supabase Storage
 * (Client Component).
 *
 * Cada archivo seleccionado se sube con un nombre único (UUID + extensión) y,
 * si la subida funciona, su URL pública se agrega al arreglo `imagenes` que
 * controla el formulario. Las imágenes ya añadidas se muestran como miniaturas
 * con un botón "✕" para quitarlas de la lista (en el MVP basta con quitar la
 * URL del arreglo; no se borra el objeto del Storage).
 *
 * La escritura en Storage la permite la política RLS `productos_img_admin_insert`
 * para el admin con sesión. Validamos en cliente que sean imágenes ≤ 5 MB.
 */

/** Límite de tamaño por imagen (5 MB), igual que la restricción del bucket. */
const MAX_BYTES = 5 * 1024 * 1024;

const CLASE_LABEL = "mb-1.5 block text-xs uppercase tracking-wider text-gris";

export function SubirImagenes({
  imagenes,
  onChange,
  deshabilitado = false,
}: {
  /** URLs públicas actuales de las imágenes del producto. */
  imagenes: string[];
  /** Notifica al formulario el nuevo arreglo de URLs. */
  onChange: (imagenes: string[]) => void;
  /** Bloquea la subida mientras se guarda el producto. */
  deshabilitado?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [subiendo, setSubiendo] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function manejarArchivos(lista: FileList | null) {
    if (!lista || lista.length === 0) return;

    setError(null);
    setSubiendo(true);

    const supabase = createClient();
    const nuevasUrls: string[] = [];

    for (const file of Array.from(lista)) {
      if (!file.type.startsWith("image/")) {
        setError("Solo se permiten archivos de imagen.");
        continue;
      }
      if (file.size > MAX_BYTES) {
        setError(`"${file.name}" supera el límite de 5 MB.`);
        continue;
      }

      const ext = file.name.split(".").pop() ?? "jpg";
      const ruta = `${crypto.randomUUID()}.${ext}`; // ruta única en el bucket

      const { error: errSubida } = await supabase.storage
        .from("productos")
        .upload(ruta, file, { cacheControl: "3600", upsert: false });

      if (errSubida) {
        setError("No se pudo subir una de las imágenes. Inténtalo de nuevo.");
        continue;
      }

      const { data } = supabase.storage.from("productos").getPublicUrl(ruta);
      nuevasUrls.push(data.publicUrl);
    }

    if (nuevasUrls.length > 0) {
      onChange([...imagenes, ...nuevasUrls]);
    }

    setSubiendo(false);
    // Permite volver a elegir el mismo archivo si hizo falta.
    if (inputRef.current) inputRef.current.value = "";
  }

  function quitar(url: string) {
    onChange(imagenes.filter((u) => u !== url));
  }

  return (
    <div>
      <label className={CLASE_LABEL}>Imágenes del producto</label>

      <div className="flex flex-wrap gap-3">
        {imagenes.map((url) => (
          <div
            key={url}
            className="relative h-20 w-20 overflow-hidden rounded-[10px] border border-linea bg-rosa-suave"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={url}
              alt="Imagen del producto"
              className="h-full w-full object-cover"
            />
            <button
              type="button"
              onClick={() => quitar(url)}
              disabled={deshabilitado}
              aria-label="Quitar imagen"
              className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-white/90 text-xs text-rojo shadow-sm transition-colors hover:bg-rojo hover:text-white disabled:opacity-50"
            >
              ✕
            </button>
          </div>
        ))}

        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={deshabilitado || subiendo}
          className="flex h-20 w-20 flex-col items-center justify-center rounded-[10px] border border-dashed border-dorado text-xs text-dorado-osc transition-colors hover:border-solid hover:bg-rosa-suave disabled:opacity-50"
        >
          {subiendo ? "Subiendo…" : "+ Imagen"}
        </button>
      </div>

      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        multiple
        onChange={(e) => void manejarArchivos(e.target.files)}
        disabled={deshabilitado || subiendo}
        className="hidden"
      />

      <p className="mt-2 text-xs text-gris">
        Sube una o varias imágenes (máx. 5 MB cada una). La primera será la
        principal en la tienda.
      </p>

      {error ? (
        <p
          role="alert"
          className="mt-2 rounded-[10px] border border-rojo/40 bg-[#fbedec] px-3 py-2 text-xs text-rojo"
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}
