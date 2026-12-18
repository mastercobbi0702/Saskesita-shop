/**
 * Arnés mínimo de React para probar componentes del panel SIN renderer (no hay
 * jsdom en el proyecto unit). Los hooks guardan su estado por orden de llamada;
 * `montar` ejecuta el componente como función y devuelve el árbol de elementos
 * (sin invocar a los hijos). Tras un cambio de estado, `montar` otra vez.
 *
 * Uso en la prueba (vi.mock se iza, por eso el import dinámico):
 *   vi.mock("react", async (o) => ({ ...(await o<typeof import("react")>()), ...(await import("./_arnes-react")).hooks }));
 */
type Elemento = { type?: unknown; props?: Record<string, unknown> };

let slots: unknown[] = [];
let cursor = 0;
let efectos: { slot: number; cb: () => void; deps?: unknown[] }[] = [];
const depsPrevias = new Map<number, unknown[] | undefined>();
export const trabajos: Promise<unknown>[] = [];
/** Lo que devuelve `useTransition` como `pendiente` (ver `simularPendiente`). */
let enCurso = false;

const sig = () => cursor++;

export const hooks = {
  useState(inicial: unknown) {
    const k = sig();
    if (!(k in slots)) slots[k] = typeof inicial === "function" ? (inicial as () => unknown)() : inicial;
    return [
      slots[k],
      (v: unknown) => {
        slots[k] = typeof v === "function" ? (v as (p: unknown) => unknown)(slots[k]) : v;
      },
    ];
  },
  useTransition: () => [
    enCurso,
    (fn: () => Promise<void>) => {
      trabajos.push(fn());
    },
  ],
  useId: () => "id",
  useRef(inicial: unknown) {
    const k = sig();
    if (!(k in slots)) slots[k] = { current: inicial };
    return slots[k];
  },
  useEffect(cb: () => void, deps?: unknown[]) {
    efectos.push({ slot: sig(), cb, deps });
  },
  useSyncExternalStore: (_suscribir: unknown, instantanea: () => unknown) => instantanea(),
};

/** Reinicia el estado de los hooks (un componente nuevo). */
export function reiniciar() {
  slots = [];
  cursor = 0;
  efectos = [];
  depsPrevias.clear();
  trabajos.length = 0;
  enCurso = false;
}

/** Simula una acción en curso: `useTransition` da `pendiente = true` hasta el próximo `reiniciar`. */
export function simularPendiente() {
  enCurso = true;
}

/** Ejecuta el componente con el estado actual y devuelve su árbol. */
export function montar<P>(componente: (p: P) => unknown, props: P): unknown {
  cursor = 0;
  efectos = [];
  return componente(props);
}

/** Corre los efectos del último `montar` cuyas dependencias cambiaron (como React tras pintar). */
export function correrEfectos() {
  for (const e of efectos) {
    const antes = depsPrevias.get(e.slot);
    const cambio = !e.deps || !antes || e.deps.some((d, i) => !Object.is(d, antes[i]));
    depsPrevias.set(e.slot, e.deps);
    if (cambio) e.cb();
  }
}

/** Todos los elementos del árbol que cumplen `pred`. */
export function buscar(nodo: unknown, pred: (n: Elemento) => boolean, hallados: Elemento[] = []): Elemento[] {
  if (Array.isArray(nodo)) nodo.forEach((n) => buscar(n, pred, hallados));
  else if (nodo && typeof nodo === "object") {
    const n = nodo as Elemento;
    if (pred(n)) hallados.push(n);
    buscar(n.props?.children, pred, hallados);
  }
  return hallados;
}

/** Texto plano del árbol. */
export function texto(nodo: unknown): string {
  if (Array.isArray(nodo)) return nodo.map(texto).join("");
  if (typeof nodo === "string" || typeof nodo === "number") return String(nodo);
  if (nodo && typeof nodo === "object") return texto((nodo as Elemento).props?.children);
  return "";
}

/** Botón por su texto. */
export const boton = (arbol: unknown, rotulo: string | RegExp) =>
  buscar(arbol, (n) => n.type === "button" && (typeof rotulo === "string" ? texto(n) === rotulo : rotulo.test(texto(n))))[0];

/** Pulsa un botón del árbol. */
export const pulsar = (arbol: unknown, rotulo: string | RegExp) => {
  const b = boton(arbol, rotulo);
  if (!b) throw new Error(`No hay botón «${String(rotulo)}»`);
  (b.props!.onClick as () => void)();
};

/** Espera a las transiciones (Server Actions simuladas) en curso. */
export const esperar = () => Promise.all(trabajos.splice(0));
