"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  crearProductoAction,
  actualizarProductoAction,
  type ProductoInput,
  type VarianteInput,
} from "@/lib/datos/acciones-productos";
import { hoyEnTienda } from "@/lib/checkout/entrega";
import { conFallo } from "@/lib/errores/codigos";
import { avisoCierreTardio, cierreACampo, cierreDesdeCampo } from "@/lib/preventas/estado";
import { ERROR_VARIANTE_REPETIDA, validarProducto, varianteRepetida } from "@/lib/productos/validar";
import type { AnticipoPct, EstadoProducto } from "@/types/database";
import type { CategoriaOpcion } from "@/lib/datos/productos-admin";
import type { OpcionEtiqueta } from "@/lib/datos/etiquetas-admin";
import {
  prepararClasificacion,
  type ClasificacionInput,
} from "@/lib/datos/clasificacion-producto";
import { SubirImagenes } from "./subir-imagenes";
import { VistaPreviaProducto } from "./vista-previa-producto";
import type { Producto } from "@/components/tienda/TarjetaProducto";
import { especificacionesFicha } from "@/lib/catalogo/especificaciones";
import { formatearPrecio } from "@/lib/formato";
import { faltaParaPublicar, textoFaltantes } from "@/lib/productos/publicar";

/**
 * Formulario de alta y edición de productos (Client Component).
 *
 * Sirve para ambos casos:
 * - alta: sin `producto`, arranca con una variante "única" vacía.
 * - edición: con `producto`, precarga datos y variantes.
 *
 * Usa `useTransition` para el guardado, muestra errores del servidor y, al
 * terminar bien, navega de vuelta al listado y refresca los datos.
 */

const CLASE_INPUT =
  "w-full rounded-[10px] border border-linea px-3 py-2 text-sm text-tinta outline-none focus:border-rosa-vivo";
const CLASE_LABEL = "mb-1.5 block text-xs uppercase tracking-wider text-gris";
/** D2: talla y color de la variante que repite a otra (el borde de `border-linea` pasa a rojo). */
const CLASE_INPUT_REPETIDA = CLASE_INPUT.replace("border-linea", "border-rojo");

/** Estado de una fila de variante en el formulario. */
interface FilaVariante {
  /** Clave estable para React (no se envía). */
  clave: string;
  /** Id en BD; vacío si es nueva. */
  id: string | null;
  talla: string;
  color: string;
  sku: string;
  precioOverride: string;
  stock: string;
  /**
   * Stock que tenía la variante al abrir el editor (`null` si la fila es
   * nueva). El servidor aplica solo la diferencia, para no pisar ventas
   * aprobadas mientras el formulario estaba abierto.
   */
  stockOriginal: number | null;
  detallesEmpaque: string;
}

/** Estado de una fila de atributo (ficha técnica) en el formulario. */
interface FilaAtributo {
  /** Clave estable para React (no se envía). */
  clave: string;
  etiqueta: string;
  valor: string;
}

/** Datos iniciales para precargar el formulario en modo edición. */
export interface ProductoInicial {
  id: string;
  nombre: string;
  slug: string;
  descripcion: string | null;
  /** Marca heredada: solo se muestra como texto si no hay fabricante. */
  marca: string | null;
  clasificacion: ClasificacionInput;
  atributos: { etiqueta: string; valor: string }[];
  categoriaId: string | null;
  precioBase: number;
  estado: EstadoProducto;
  esPreventa: boolean;
  anticipoPct: AnticipoPct | null;
  anticipoMinimoMonto: number | null;
  fechaEstimadaLlegada: string | null;
  paisOrigen: string | null;
  /** Fase 5 (spec preventas §6). */
  preventaCierreEn?: string | null;
  preventaCupo?: number | null;
  preventaLimitePorPersona?: number | null;
  /**
   * B5 T3 (B/PV-02; T&C 6.1): piezas de preventa por llegar. Con alguna, la
   * fecha se bloquea: se cambia con «Cambiar fecha y avisar» en Preventas.
   */
  preventasPorLlegar?: number;
  /**
   * B5-bis T15 (3): la preventa se canceló (por el proveedor): «Cambiar fecha y avisar» ya no
   * está en Preventas, así que la ayuda de la fecha no lleva a ella.
   */
  preventaCancelada?: boolean;
  imagenes: string[];
  variantes: {
    id: string;
    talla: string | null;
    color: string | null;
    sku: string | null;
    precioOverride: number | null;
    stock: number;
    detallesEmpaque: string | null;
  }[];
}

let contadorClaves = 0;
function nuevaClave(): string {
  contadorClaves += 1;
  return `v-${contadorClaves}`;
}

function filaVacia(): FilaVariante {
  return {
    clave: nuevaClave(),
    id: null,
    talla: "",
    color: "",
    sku: "",
    precioOverride: "",
    stock: "0",
    stockOriginal: null,
    detallesEmpaque: "",
  };
}

/** Sugerencias de país de origen (LFPC 33); lo que manda es lo que dice la caja. */
const PAISES_SUGERIDOS = ["Japón", "China", "Corea del Sur", "Taiwán", "Estados Unidos", "México", "Tailandia", "Vietnam"];

const ESTADOS: { valor: EstadoProducto; etiqueta: string }[] = [
  { valor: "borrador", etiqueta: "Borrador" },
  { valor: "activo", etiqueta: "Activo" },
  { valor: "inactivo", etiqueta: "Inactivo" },
];

/** Sugerencias del editor (Sección 6 §2.9); se puede escribir cualquier otro valor. */
const ESCALAS = ["1/4", "1/6", "1/7", "1/8"];
const MATERIALES = ["PVC", "ABS", "PVC y ABS", "Resina", "Acrílico", "Felpa"];

export function FormularioProducto({
  categorias,
  fabricantes,
  series,
  producto,
}: {
  categorias: CategoriaOpcion[];
  fabricantes: OpcionEtiqueta[];
  series: OpcionEtiqueta[];
  producto?: ProductoInicial;
}) {
  const router = useRouter();
  const esEdicion = !!producto;

  const [nombre, setNombre] = useState(producto?.nombre ?? "");
  const [slug, setSlug] = useState(producto?.slug ?? "");
  const [descripcion, setDescripcion] = useState(producto?.descripcion ?? "");
  const [categoriaId, setCategoriaId] = useState(producto?.categoriaId ?? "");
  const inicial = producto?.clasificacion;
  const [fabricanteId, setFabricanteId] = useState(inicial?.fabricanteId ?? "");
  const [franquiciaId, setFranquiciaId] = useState(inicial?.franquiciaId ?? "");
  const [escala, setEscala] = useState(inicial?.escala ?? "");
  const [altura, setAltura] = useState(
    inicial?.alturaCm != null ? String(inicial.alturaCm) : "",
  );
  const [material, setMaterial] = useState(inicial?.material ?? "");
  const [precioBase, setPrecioBase] = useState(
    producto ? String(producto.precioBase) : "",
  );
  const [estado, setEstado] = useState<EstadoProducto>(
    producto?.estado ?? "borrador",
  );
  const [esPreventa, setEsPreventa] = useState(producto?.esPreventa ?? false);
  const [modoAnticipo, setModoAnticipo] = useState<"pct" | "monto">(
    producto?.anticipoMinimoMonto != null ? "monto" : "pct",
  );
  const [anticipoPct, setAnticipoPct] = useState(
    producto?.anticipoPct != null ? String(producto.anticipoPct) : "50",
  );
  const [anticipoMonto, setAnticipoMonto] = useState(
    producto?.anticipoMinimoMonto != null ? String(producto.anticipoMinimoMonto) : "",
  );
  const [paisOrigen, setPaisOrigen] = useState(producto?.paisOrigen ?? "");
  const manana = new Date(Date.parse(`${hoyEnTienda()}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const [fechaLlegada, setFechaLlegada] = useState(
    producto?.fechaEstimadaLlegada ?? "",
  );
  // B5 T3: con piezas por llegar, la fecha no se mueve desde aquí.
  const porLlegar = producto?.preventasPorLlegar ?? 0;
  const fechaBloqueada = porLlegar > 0;
  // Fase 5 (spec preventas §6): cierre en hora del Centro, cupo y límite; opcionales.
  const [cierre, setCierre] = useState(
    producto?.preventaCierreEn ? cierreACampo(producto.preventaCierreEn) : "",
  );
  const [cupo, setCupo] = useState(
    producto?.preventaCupo != null ? String(producto.preventaCupo) : "",
  );
  const [limite, setLimite] = useState(
    producto?.preventaLimitePorPersona != null
      ? String(producto.preventaLimitePorPersona)
      : "",
  );
  const avisoCierre = esPreventa
    ? avisoCierreTardio(cierreDesdeCampo(cierre), fechaLlegada || null)
    : null;
  const [imagenes, setImagenes] = useState<string[]>(producto?.imagenes ?? []);

  const [variantes, setVariantes] = useState<FilaVariante[]>(() => {
    if (producto && producto.variantes.length > 0) {
      return producto.variantes.map((v) => ({
        clave: nuevaClave(),
        id: v.id,
        talla: v.talla ?? "",
        color: v.color ?? "",
        sku: v.sku ?? "",
        precioOverride:
          v.precioOverride != null ? String(v.precioOverride) : "",
        stock: String(v.stock),
        stockOriginal: v.stock,
        detallesEmpaque: v.detallesEmpaque ?? "",
      }));
    }
    return [filaVacia()];
  });

  const [atributos, setAtributos] = useState<FilaAtributo[]>(() =>
    (producto?.atributos ?? []).map((a) => ({
      clave: nuevaClave(),
      etiqueta: a.etiqueta,
      valor: a.valor,
    })),
  );

  const [error, setError] = useState<string | null>(null);
  const [pendiente, startTransition] = useTransition();

  function actualizarFila(
    clave: string,
    campo: keyof FilaVariante,
    valor: string,
  ) {
    setVariantes((prev) =>
      prev.map((f) => (f.clave === clave ? { ...f, [campo]: valor } : f)),
    );
  }

  function agregarFila() {
    setVariantes((prev) => [...prev, filaVacia()]);
  }

  function quitarFila(clave: string) {
    setVariantes((prev) =>
      prev.length <= 1 ? prev : prev.filter((f) => f.clave !== clave),
    );
  }

  function actualizarAtributo(
    clave: string,
    campo: "etiqueta" | "valor",
    valor: string,
  ) {
    setAtributos((prev) =>
      prev.map((a) => (a.clave === clave ? { ...a, [campo]: valor } : a)),
    );
  }

  function agregarAtributo() {
    setAtributos((prev) => [
      ...prev,
      { clave: nuevaClave(), etiqueta: "", valor: "" },
    ]);
  }

  function quitarAtributo(clave: string) {
    setAtributos((prev) => prev.filter((a) => a.clave !== clave));
  }

  /** Convierte el estado del formulario en el payload de la acción. */
  function construirPayload(): ProductoInput {
    const variantesInput: VarianteInput[] = variantes.map((f) => ({
      id: f.id,
      talla: f.talla.trim() || null,
      color: f.color.trim() || null,
      sku: f.sku.trim() || null,
      precioOverride:
        f.precioOverride.trim() === "" ? null : Number(f.precioOverride),
      stock: f.stock.trim() === "" ? 0 : Math.trunc(Number(f.stock)),
      stockOriginal: f.stockOriginal,
      detallesEmpaque: f.detallesEmpaque.trim() || null,
    }));

    const atributosInput = atributos
      .map((a) => ({ etiqueta: a.etiqueta.trim(), valor: a.valor.trim() }))
      .filter((a) => a.etiqueta !== "" || a.valor !== "");

    return {
      nombre,
      slug,
      descripcion: descripcion.trim() === "" ? null : descripcion,
      clasificacion: {
        fabricanteId: fabricanteId === "" ? null : fabricanteId,
        franquiciaId: franquiciaId === "" ? null : franquiciaId,
        escala: escala.trim() === "" ? null : escala,
        alturaCm: altura.trim() === "" ? null : Number(altura),
        material: material.trim() === "" ? null : material,
      },
      atributos: atributosInput,
      categoriaId: categoriaId === "" ? null : categoriaId,
      precioBase: precioBase.trim() === "" ? 0 : Number(precioBase),
      estado,
      esPreventa,
      anticipoPct: esPreventa && modoAnticipo === "pct" ? Number(anticipoPct) : null,
      anticipoMinimoMonto:
        esPreventa && modoAnticipo === "monto" && anticipoMonto.trim() !== "" ? Number(anticipoMonto) : null,
      paisOrigen: paisOrigen.trim() || null,
      fechaEstimadaLlegada:
        esPreventa && fechaLlegada.trim() !== "" ? fechaLlegada : null,
      preventaCierreEn: esPreventa ? cierreDesdeCampo(cierre) : null,
      preventaCupo: esPreventa && cupo.trim() !== "" ? Number(cupo) : null,
      preventaLimitePorPersona:
        esPreventa && limite.trim() !== "" ? Number(limite) : null,
      imagenes,
      variantes: variantesInput,
      // B5-bis T15 (3): si al guardar ya no hay piezas por llegar, la acción pide recargar.
      ...(fechaBloqueada ? { fechaBloqueadaAlAbrir: true } : {}),
    };
  }

  /** Las mismas reglas que el servidor (src/lib/productos/validar.ts). */
  function validarCliente(payload: ProductoInput): string | null {
    // Fase 5: null de cierreDesdeCampo = vacío o ilegible; un ilegible no puede guardarse como «sin cierre».
    if (esPreventa && cierre !== "" && cierreDesdeCampo(cierre) === null) {
      return "La fecha y hora de cierre no son válidas.";
    }
    // B5-bis T15 (3): la fecha bloqueada solo se perdona si ya estaba activo.
    // B6 T10 (7): la preventa cancelada no tiene «Cambiar fecha y avisar»: su propio mensaje.
    const error = validarProducto(payload, hoyEnTienda(), {
      fechaBloqueada,
      estadoPrevio: producto?.estado ?? null,
      ...(producto?.preventaCancelada ? { preventaCancelada: true } : {}),
    });
    if (error) return error;
    const clasificacion = prepararClasificacion(payload.clasificacion);
    return clasificacion.ok ? null : clasificacion.error;
  }

  // D2: con el aviso de variante repetida se marca la fila que repite; al corregirla deja de marcarse.
  const filaRepetida = error === ERROR_VARIANTE_REPETIDA ? varianteRepetida(variantes) : -1;
  const marcaRepetida = (i: number) =>
    i === filaRepetida ? ({ "aria-invalid": true, "aria-describedby": "error-producto" } as const) : {};

  // Spec panel-hoy §6: qué le falta para publicarse y la vista previa de la tienda.
  const faltan = faltaParaPublicar({ imagenes, paisOrigen });
  const yaPublicado = producto?.estado === "activo";
  const fabricante = fabricantes.find((f) => f.id === fabricanteId) ?? null;
  const especificaciones = especificacionesFicha({
    fabricante,
    marca: producto?.marca ?? null,
    franquicia: series.find((s) => s.id === franquiciaId) ?? null,
    escala: escala.trim() || null,
    alturaCm: altura.trim() !== "" && Number.isFinite(Number(altura)) ? Number(altura) : null,
    material: material.trim() || null,
    paisOrigen: paisOrigen.trim() || null,
    atributos: atributos
      .map((a) => ({ etiqueta: a.etiqueta.trim(), valor: a.valor.trim() }))
      .filter((a) => a.etiqueta !== "" && a.valor !== ""),
  });
  const vistaPrevia: Producto = {
    id: producto?.id ?? "nuevo",
    categoria: categorias.find((c) => c.id === categoriaId)?.nombre ?? "",
    // Sin nombre aún no repite el rótulo del campo: el aria-label de la tarjeta («Ver producto: …»)
    // haría que `getByLabel("Nombre del producto")` resolviera a dos elementos.
    nombre: nombre.trim() || "Sin nombre todavía",
    precio: formatearPrecio(Number(precioBase) || 0),
    marca: fabricante?.nombre ?? producto?.marca ?? null,
    preventa: esPreventa,
    imagen: imagenes[0] ?? null,
  };

  function guardar() {
    setError(null);
    const payload = construirPayload();

    const errCliente = validarCliente(payload);
    if (errCliente) {
      setError(errCliente);
      return;
    }

    startTransition(async () => {
      // conFallo: una red caída no manda el panel al error.tsx ni pierde lo capturado.
      const res = await conFallo(
        esEdicion ? actualizarProductoAction(producto!.id, payload) : crearProductoAction(payload),
      );

      if (!res.ok) {
        setError(res.error);
        return;
      }

      // Navegación DURA a propósito: en Next 16 (bug vercel/next.js#86055) una
      // navegación/refresh del router disparada dentro de la transición de un
      // Server Action puede no llegar a commitear nunca y la UI se queda en
      // "Guardando…" aunque el guardado sí se aplicó. La recarga completa
      // garantiza salir con datos frescos; en el panel su costo es irrelevante.
      window.location.assign("/panel/productos");
    });
  }

  return (
    <div className="max-w-4xl">
      {/* Datos básicos */}
      <section className="mb-5 rounded-md border border-linea bg-white p-6">
        <h2 className="font-serif text-lg text-tinta">Datos básicos</h2>
        <p className="mb-5 text-sm text-gris">
          Información principal que verán las clientas en la ficha del producto.
        </p>

        <div className="mb-4">
          <label className={CLASE_LABEL} htmlFor="nombre">
            Nombre del producto
          </label>
          <input
            id="nombre"
            type="text"
            value={nombre}
            onChange={(e) => setNombre(e.target.value)}
            disabled={pendiente}
            className={CLASE_INPUT}
            placeholder="Ej. Figura Naruto Uzumaki"
          />
        </div>

        <div className="mb-4">
          <label className={CLASE_LABEL} htmlFor="slug">
            Slug (URL)
          </label>
          <input
            id="slug"
            type="text"
            value={slug}
            onChange={(e) => setSlug(e.target.value)}
            disabled={pendiente}
            className={CLASE_INPUT}
            placeholder="Se genera del nombre si lo dejas vacío"
          />
          <p className="mt-1.5 text-xs text-gris">
            Déjalo vacío para autogenerarlo desde el nombre (minúsculas, sin
            acentos, guiones).
          </p>
        </div>

        <div className="mb-4 grid gap-4 sm:grid-cols-2">
          <div>
            <label className={CLASE_LABEL} htmlFor="categoria">
              Categoría
            </label>
            <select
              id="categoria"
              value={categoriaId}
              onChange={(e) => setCategoriaId(e.target.value)}
              disabled={pendiente}
              className={CLASE_INPUT}
            >
              <option value="">Sin categoría</option>
              {categorias.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className={CLASE_LABEL} htmlFor="precio">
              Precio base
            </label>
            <input
              id="precio"
              type="number"
              min="0"
              step="0.01"
              inputMode="decimal"
              value={precioBase}
              onChange={(e) => setPrecioBase(e.target.value)}
              disabled={pendiente}
              className={CLASE_INPUT}
              placeholder="0.00"
            />
            <p className="mt-1.5 text-xs text-gris">
              Cada variante puede ajustar su propio precio.
            </p>
          </div>
        </div>

        <div className="mb-4">
          <label className={CLASE_LABEL} htmlFor="pais-origen">
            País de origen
          </label>
          <input
            id="pais-origen"
            type="text"
            list="paises-origen"
            value={paisOrigen}
            onChange={(e) => setPaisOrigen(e.target.value)}
            disabled={pendiente}
            maxLength={60}
            className={`${CLASE_INPUT} max-w-xs`}
            placeholder="Ej. Japón"
            aria-describedby="pais-origen-ayuda"
          />
          <datalist id="paises-origen">
            {PAISES_SUGERIDOS.map((p) => (
              <option key={p} value={p} />
            ))}
          </datalist>
          <p id="pais-origen-ayuda" className="mt-1.5 text-xs text-gris">
            Copia lo que dice la caja. La ficha dirá «País de origen: …». Obligatorio para publicar; si lo dejas vacío, solo puedes guardarlo como borrador.
          </p>
        </div>

        <div className="mb-4">
          <label className={CLASE_LABEL} htmlFor="estado">
            Estado
          </label>
          <select
            id="estado"
            value={estado}
            onChange={(e) => setEstado(e.target.value as EstadoProducto)}
            disabled={pendiente}
            className={`${CLASE_INPUT} max-w-xs`}
          >
            {ESTADOS.map((e) => (
              <option key={e.valor} value={e.valor}>
                {e.etiqueta}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className={CLASE_LABEL} htmlFor="descripcion">
            Descripción
          </label>
          <textarea
            id="descripcion"
            value={descripcion}
            onChange={(e) => setDescripcion(e.target.value)}
            disabled={pendiente}
            rows={4}
            className={`${CLASE_INPUT} resize-y`}
            placeholder="Detalles del producto…"
          />
        </div>

        <div className="mt-4">
          <SubirImagenes
            imagenes={imagenes}
            onChange={setImagenes}
            deshabilitado={pendiente}
          />
        </div>
      </section>

      {/* Preventa */}
      <section className="mb-5 rounded-md border border-linea bg-white p-6">
        <h2 className="font-serif text-lg text-tinta">Preventa</h2>
        <p className="mb-5 text-sm text-gris">
          Activa la preventa para cobrar un anticipo antes de que llegue el
          producto.
        </p>

        <label className="flex cursor-pointer items-center gap-3 text-sm text-tinta">
          <input
            type="checkbox"
            checked={esPreventa}
            onChange={(e) => setEsPreventa(e.target.checked)}
            disabled={pendiente}
            className="h-4 w-4 accent-rosa-vivo"
          />
          Es preventa (las clientas pagan un anticipo y el saldo al llegar la
          mercancía)
        </label>

        {esPreventa ? (
          <div className="mt-5 space-y-4">
            <fieldset>
              <legend className={CLASE_LABEL}>Anticipo mínimo</legend>
              <div className="flex flex-wrap gap-4 text-sm text-tinta">
                <label className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="modo-anticipo"
                    value="pct"
                    checked={modoAnticipo === "pct"}
                    onChange={() => setModoAnticipo("pct")}
                    disabled={pendiente}
                    className="accent-rosa-vivo"
                  />
                  Porcentaje del precio
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="modo-anticipo"
                    value="monto"
                    checked={modoAnticipo === "monto"}
                    onChange={() => setModoAnticipo("monto")}
                    disabled={pendiente}
                    className="accent-rosa-vivo"
                  />
                  Monto fijo por pieza
                </label>
              </div>
            </fieldset>
            <div className="grid gap-4 sm:grid-cols-2">
              {modoAnticipo === "pct" ? (
                <div>
                  <label className={CLASE_LABEL} htmlFor="anticipo">
                    % de anticipo
                  </label>
                  <input
                    id="anticipo"
                    type="number"
                    min="1"
                    max="100"
                    step="1"
                    inputMode="numeric"
                    value={anticipoPct}
                    onChange={(e) => setAnticipoPct(e.target.value)}
                    disabled={pendiente}
                    className={CLASE_INPUT}
                  />
                  <p className="mt-1.5 text-xs text-gris">
                    Lo mínimo que paga al apartar; puede adelantar más, hasta el precio.
                  </p>
                </div>
              ) : (
                <div>
                  <label className={CLASE_LABEL} htmlFor="anticipo-monto">
                    Anticipo mínimo por pieza ($)
                  </label>
                  <input
                    id="anticipo-monto"
                    type="number"
                    min="0.01"
                    step="0.01"
                    inputMode="decimal"
                    value={anticipoMonto}
                    onChange={(e) => setAnticipoMonto(e.target.value)}
                    disabled={pendiente}
                    className={CLASE_INPUT}
                  />
                </div>
              )}
              <div>
                <label className={CLASE_LABEL} htmlFor="fecha">
                  Fecha estimada de llegada
                </label>
                <input
                  id="fecha"
                  type="date"
                  min={manana}
                  value={fechaLlegada}
                  onChange={(e) => setFechaLlegada(e.target.value)}
                  disabled={pendiente || fechaBloqueada}
                  className={CLASE_INPUT}
                  aria-describedby="fecha-ayuda"
                />
                <p id="fecha-ayuda" className="mt-1.5 text-xs text-gris">
                  {fechaBloqueada && producto?.preventaCancelada ? (
                    `Hay ${porLlegar} pieza(s) en preventa por llegar y la preventa está cancelada: su fecha ya no se cambia.`
                  ) : fechaBloqueada ? (
                    <>
                      {`Hay ${porLlegar} pieza(s) en preventa por llegar. Para cambiar la fecha usa `}
                      <Link
                        href={`/panel/preventas/${producto!.id}#nueva-fecha`}
                        className="text-rosa-osc underline"
                      >
                        «Cambiar fecha y avisar» en Preventas
                      </Link>
                      : les avisa a todas por correo.
                    </>
                  ) : (
                    "Obligatoria y futura si el producto está activo. La clienta ve el mes y el año."
                  )}
                </p>
              </div>
            </div>
            <fieldset>
              <legend className={CLASE_LABEL}>Cierre, cupo y límite (opcionales)</legend>
              <div className="grid gap-4 sm:grid-cols-3">
                <div>
                  <label className={CLASE_LABEL} htmlFor="cierre">
                    Cierre de la preventa (hora del Centro)
                  </label>
                  <input
                    id="cierre"
                    type="datetime-local"
                    value={cierre}
                    onChange={(e) => setCierre(e.target.value)}
                    disabled={pendiente}
                    className={CLASE_INPUT}
                    aria-describedby="cierre-ayuda"
                  />
                  <p id="cierre-ayuda" className="mt-1.5 text-xs text-gris">
                    Después de esta hora ya no se aparta. Vacío = sin cierre.
                  </p>
                </div>
                <div>
                  <label className={CLASE_LABEL} htmlFor="cupo">
                    Cupo (piezas)
                  </label>
                  <input
                    id="cupo"
                    type="number"
                    min="1"
                    step="1"
                    inputMode="numeric"
                    value={cupo}
                    onChange={(e) => setCupo(e.target.value)}
                    disabled={pendiente}
                    className={CLASE_INPUT}
                    aria-describedby="cupo-ayuda"
                  />
                  <p id="cupo-ayuda" className="mt-1.5 text-xs text-gris">
                    Vacío = sin límite. La ficha dice «Quedan N lugares» con 10 o menos.
                  </p>
                </div>
                <div>
                  <label className={CLASE_LABEL} htmlFor="limite">
                    Límite por persona
                  </label>
                  <input
                    id="limite"
                    type="number"
                    min="1"
                    step="1"
                    inputMode="numeric"
                    value={limite}
                    onChange={(e) => setLimite(e.target.value)}
                    disabled={pendiente}
                    className={CLASE_INPUT}
                    aria-describedby="limite-ayuda"
                  />
                  <p id="limite-ayuda" className="mt-1.5 text-xs text-gris">
                    Piezas por clienta (mismo correo o teléfono), sumando sus pedidos.
                  </p>
                </div>
              </div>
              {avisoCierre ? (
                <p role="status" className="mt-2 text-xs text-dorado-osc">
                  {avisoCierre}
                </p>
              ) : null}
            </fieldset>
          </div>
        ) : null}
      </section>

      {/* Variantes */}
      <section className="mb-5 rounded-md border border-linea bg-white p-6">
        <h2 className="font-serif text-lg text-tinta">Variantes</h2>
        <p className="mb-5 text-sm text-gris">
          Talla y color con su propio SKU, stock y precio. Si el producto no
          tiene variantes, deja una sola fila «única» con su stock.
        </p>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-sm">
            <thead>
              <tr className="border-b border-linea text-left text-xs uppercase tracking-wider text-gris">
                <th className="px-2 py-2 font-semibold">Talla</th>
                <th className="px-2 py-2 font-semibold">Color</th>
                <th className="px-2 py-2 font-semibold">SKU</th>
                <th className="px-2 py-2 font-semibold">Stock</th>
                <th className="px-2 py-2 font-semibold">Precio (opcional)</th>
                <th className="px-2 py-2 font-semibold">Detalles del empaque</th>
                <th className="px-2 py-2" />
              </tr>
            </thead>
            <tbody>
              {variantes.map((f, i) => (
                <tr
                  key={f.clave}
                  className={`border-b border-linea last:border-0${i === filaRepetida ? " bg-[#fbedec]" : ""}`}
                >
                  <td className="px-2 py-2">
                    <input
                      type="text"
                      value={f.talla}
                      onChange={(e) =>
                        actualizarFila(f.clave, "talla", e.target.value)
                      }
                      disabled={pendiente}
                      className={i === filaRepetida ? CLASE_INPUT_REPETIDA : CLASE_INPUT}
                      placeholder="—"
                      {...marcaRepetida(i)}
                    />
                  </td>
                  <td className="px-2 py-2">
                    <input
                      type="text"
                      value={f.color}
                      onChange={(e) =>
                        actualizarFila(f.clave, "color", e.target.value)
                      }
                      disabled={pendiente}
                      className={i === filaRepetida ? CLASE_INPUT_REPETIDA : CLASE_INPUT}
                      placeholder="—"
                      {...marcaRepetida(i)}
                    />
                  </td>
                  <td className="px-2 py-2">
                    <input
                      type="text"
                      value={f.sku}
                      onChange={(e) =>
                        actualizarFila(f.clave, "sku", e.target.value)
                      }
                      disabled={pendiente}
                      className={`${CLASE_INPUT} font-mono`}
                      placeholder="SKU"
                    />
                  </td>
                  <td className="px-2 py-2">
                    <input
                      type="number"
                      min="0"
                      step="1"
                      inputMode="numeric"
                      value={f.stock}
                      onChange={(e) =>
                        actualizarFila(f.clave, "stock", e.target.value)
                      }
                      disabled={pendiente}
                      className={`${CLASE_INPUT} font-mono`}
                      aria-label="Stock"
                    />
                  </td>
                  <td className="px-2 py-2">
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      inputMode="decimal"
                      value={f.precioOverride}
                      onChange={(e) =>
                        actualizarFila(
                          f.clave,
                          "precioOverride",
                          e.target.value,
                        )
                      }
                      disabled={pendiente}
                      className={`${CLASE_INPUT} font-mono`}
                      placeholder="Base"
                    />
                  </td>
                  <td className="px-2 py-2">
                    <input
                      type="text"
                      value={f.detallesEmpaque}
                      onChange={(e) => actualizarFila(f.clave, "detallesEmpaque", e.target.value)}
                      disabled={pendiente}
                      maxLength={300}
                      className={CLASE_INPUT}
                      placeholder="Ej. caja con esquina golpeada"
                      aria-label="Detalles del empaque"
                    />
                  </td>
                  <td className="px-2 py-2 text-center">
                    <button
                      type="button"
                      onClick={() => quitarFila(f.clave)}
                      disabled={pendiente || variantes.length <= 1}
                      className="h-9 w-9 rounded-[10px] bg-[#fbedec] text-rojo transition-colors hover:bg-rojo hover:text-white disabled:opacity-40 disabled:hover:bg-[#fbedec] disabled:hover:text-rojo"
                      aria-label="Quitar variante"
                    >
                      ×
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <button
          type="button"
          onClick={agregarFila}
          disabled={pendiente}
          className="mt-4 rounded-[10px] border border-dashed border-dorado px-4 py-2 text-sm text-dorado-osc transition-colors hover:border-solid hover:bg-rosa-suave disabled:opacity-50"
        >
          + Agregar variante
        </button>
      </section>

      {/* Fabricante, serie y especificaciones (Sección 6 · M1), antes de la ficha técnica */}
      <section className="mb-5 rounded-md border border-linea bg-white p-6">
        <h2 className="font-serif text-lg text-tinta">
          Fabricante, serie y especificaciones
        </h2>
        <p className="mb-5 text-sm text-gris">
          Se muestran en «Especificaciones» de la ficha. La marca del producto
          se toma del fabricante.
        </p>

        <div className="mb-4 grid gap-4 sm:grid-cols-2">
          <div>
            <label className={CLASE_LABEL} htmlFor="fabricante">
              Fabricante
            </label>
            <select
              id="fabricante"
              value={fabricanteId}
              onChange={(e) => setFabricanteId(e.target.value)}
              disabled={pendiente}
              className={CLASE_INPUT}
            >
              <option value="">Sin fabricante</option>
              {fabricantes.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.nombre}
                </option>
              ))}
            </select>
            {!fabricanteId && producto?.marca ? (
              <p className="mt-1.5 text-xs text-gris">
                Marca heredada:{" "}
                <span className="font-medium text-tinta">{producto.marca}</span>.
                Elige un fabricante para reemplazarla.
              </p>
            ) : null}
            <Link
              href="/panel/fabricantes"
              target="_blank"
              className="mt-1.5 inline-block text-xs text-rosa-osc underline"
            >
              Administrar fabricantes (abre otra pestaña)
            </Link>
          </div>
          <div>
            <label className={CLASE_LABEL} htmlFor="serie">
              Serie
            </label>
            <select
              id="serie"
              value={franquiciaId}
              onChange={(e) => setFranquiciaId(e.target.value)}
              disabled={pendiente}
              className={CLASE_INPUT}
            >
              <option value="">Sin serie</option>
              {series.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.nombre}
                </option>
              ))}
            </select>
            <Link
              href="/panel/series"
              target="_blank"
              className="mt-1.5 inline-block text-xs text-rosa-osc underline"
            >
              Administrar series (abre otra pestaña)
            </Link>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className={CLASE_LABEL} htmlFor="escala">
              Escala
            </label>
            <input
              id="escala"
              type="text"
              list="escalas"
              value={escala}
              onChange={(e) => setEscala(e.target.value)}
              disabled={pendiente}
              maxLength={20}
              className={CLASE_INPUT}
              placeholder="Ej. 1/7"
            />
            <datalist id="escalas">
              {ESCALAS.map((v) => (
                <option key={v} value={v} />
              ))}
            </datalist>
          </div>
          <div>
            <label className={CLASE_LABEL} htmlFor="altura">
              Altura (cm)
            </label>
            <input
              id="altura"
              type="number"
              min="0.1"
              max="999.9"
              step="0.1"
              inputMode="decimal"
              value={altura}
              onChange={(e) => setAltura(e.target.value)}
              disabled={pendiente}
              className={CLASE_INPUT}
              placeholder="Ej. 25.5"
            />
          </div>
          <div>
            <label className={CLASE_LABEL} htmlFor="material">
              Material
            </label>
            <input
              id="material"
              type="text"
              list="materiales"
              value={material}
              onChange={(e) => setMaterial(e.target.value)}
              disabled={pendiente}
              maxLength={80}
              className={CLASE_INPUT}
              placeholder="Ej. PVC y ABS"
            />
            <datalist id="materiales">
              {MATERIALES.map((v) => (
                <option key={v} value={v} />
              ))}
            </datalist>
          </div>
        </div>
      </section>

      {/* Ficha técnica (atributos por tipo: medidas/materiales, ingredientes…) */}
      <section className="mb-5 rounded-md border border-linea bg-white p-6">
        <h2 className="font-serif text-lg text-tinta">Ficha técnica</h2>
        <p className="mb-5 text-sm text-gris">
          Atributos opcionales que se muestran en la ficha del producto. Útil
          para medidas y materiales (ropa) o ingredientes (alimentos). Ej.
          «Material» → «Algodón 100%».
        </p>

        {atributos.length > 0 && (
          <div className="mb-4 space-y-3">
            {atributos.map((a) => (
              <div key={a.clave} className="flex flex-wrap items-center gap-3">
                <input
                  type="text"
                  value={a.etiqueta}
                  onChange={(e) =>
                    actualizarAtributo(a.clave, "etiqueta", e.target.value)
                  }
                  disabled={pendiente}
                  className={`${CLASE_INPUT} sm:max-w-[220px]`}
                  placeholder="Etiqueta (ej. Material)"
                  aria-label="Etiqueta del atributo"
                />
                <input
                  type="text"
                  value={a.valor}
                  onChange={(e) =>
                    actualizarAtributo(a.clave, "valor", e.target.value)
                  }
                  disabled={pendiente}
                  className={`${CLASE_INPUT} flex-1`}
                  placeholder="Valor (ej. Algodón 100%)"
                  aria-label="Valor del atributo"
                />
                <button
                  type="button"
                  onClick={() => quitarAtributo(a.clave)}
                  disabled={pendiente}
                  className="h-9 w-9 shrink-0 rounded-[10px] bg-[#fbedec] text-rojo transition-colors hover:bg-rojo hover:text-white disabled:opacity-40"
                  aria-label="Quitar atributo"
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        )}

        <button
          type="button"
          onClick={agregarAtributo}
          disabled={pendiente}
          className="rounded-[10px] border border-dashed border-dorado px-4 py-2 text-sm text-dorado-osc transition-colors hover:border-solid hover:bg-rosa-suave disabled:opacity-50"
        >
          + Agregar atributo
        </button>
      </section>

      {/* La región viva existe siempre: así el lector anuncia cuando cambia lo que falta. */}
      <p
        role="status"
        data-aviso-publicar
        className={
          faltan.length > 0
            ? "mb-4 rounded-[10px] border border-dorado/60 bg-[#fdf6ea] px-4 py-3 text-sm text-tinta"
            : "sr-only"
        }
      >
        {faltan.length === 0
          ? ""
          : yaPublicado
            ? // A/H13: uno publicado se guarda sin foto, pero no sin país.
              paisOrigen.trim()
              ? `Le falta ${textoFaltantes(faltan)}. Ya está publicado: complétalo pronto (sale en «Hoy» hasta entonces).`
              : `Le falta ${textoFaltantes(faltan)}. Ya está publicado: para guardar cambios escribe su país de origen.`
            : `Le falta ${textoFaltantes(faltan)}: puedes guardarlo como borrador, pero no publicarlo.`}
      </p>

      <VistaPreviaProducto producto={vistaPrevia} especificaciones={especificaciones} />

      {error ? (
        <p
          id="error-producto"
          className="mb-4 rounded-[10px] border border-rojo/40 bg-[#fbedec] px-4 py-3 text-sm text-rojo"
        >
          {error}
        </p>
      ) : null}

      <div className="flex items-center justify-end gap-3">
        <button
          type="button"
          onClick={() => router.push("/panel/productos")}
          disabled={pendiente}
          className="rounded-[10px] border border-linea bg-white px-5 py-2.5 text-sm text-gris transition-colors hover:border-dorado hover:text-dorado-osc disabled:opacity-50"
        >
          Cancelar
        </button>
        <button
          type="button"
          onClick={guardar}
          disabled={pendiente}
          className="rounded-full border border-rosa-vivo bg-rosa-vivo px-6 py-2.5 text-sm font-medium text-white transition-colors hover:bg-rosa-vivo/90 disabled:opacity-50"
        >
          {pendiente
            ? "Guardando…"
            : esEdicion
              ? "Guardar cambios"
              : "Crear producto"}
        </button>
      </div>
    </div>
  );
}
