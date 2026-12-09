# Supabase · Saskesita

Base de datos del e-commerce de coleccionables japoneses. PostgreSQL gestionado por Supabase (plan gratuito).

## Estructura

```
supabase/
  migrations/
    0001_schema.sql   # Tablas, enums, índices y comentarios
    0002_rls.sql      # Row Level Security y políticas
    0003_seed.sql     # Datos de prueba para desarrollo local
  README.md           # Este archivo
```

Las migraciones deben aplicarse **en orden** (0001 → 0002 → 0003).

---

## Cómo aplicar las migraciones

### Opción A — SQL Editor de Supabase (recomendado para empezar)

1. Entra al panel de tu proyecto en [supabase.com](https://supabase.com).
2. Ve a **SQL Editor** → **New query**.
3. Copia y pega el contenido de `0001_schema.sql` y ejecútalo (**Run**).
4. Repite con `0002_rls.sql`.
5. Repite con `0003_seed.sql` (solo en desarrollo; no en producción).

> Si algo falla, revisa el mensaje de error. Las migraciones usan
> `create extension if not exists`, `on conflict do nothing` y nombres fijos,
> por lo que reaplicar el seed no duplica datos, pero **reaplicar el esquema sí
> fallará** porque los `create type` / `create table` no son idempotentes.
> Para reaplicar el esquema desde cero, primero limpia el `public` schema.

### Opción B — Supabase CLI

Requiere la [Supabase CLI](https://supabase.com/docs/guides/cli) instalada.

```bash
# 1. Inicia sesión y enlaza el proyecto (una sola vez)
supabase login
supabase link --project-ref TU_PROJECT_REF

# 2. Aplica las migraciones de la carpeta supabase/migrations
supabase db push --remote
```

> Desde la CLI v3, `supabase db push` sin `--remote` apunta a la base LOCAL;
> `--remote` es el proyecto enlazado (pide confirmación antes de aplicar).
> `supabase db push --remote` aplica los archivos de `migrations/` en orden alfabético,
> de ahí la numeración `0001_`, `0002_`, `0003_`.
> Para desarrollo 100% local con Docker: `supabase start` + `supabase db reset`
> (esto reaplica todas las migraciones, incluido el seed).

---

## Storage: bucket de comprobantes

Los comprobantes de **transferencia manual** se guardan en un bucket
**privado** llamado `comprobantes`. La tabla `comprobantes.archivo_url`
apunta a la ruta dentro de ese bucket.

### Crearlo desde el panel

1. Ve a **Storage** → **New bucket**.
2. Nombre: `comprobantes`.
3. Desmarca **Public bucket** (debe quedar **privado**).
4. **Create bucket**.

### Crearlo por SQL (alternativa)

```sql
insert into storage.buckets (id, name, public)
values ('comprobantes', 'comprobantes', false)
on conflict (id) do nothing;
```

> Como el bucket es privado, el acceso a los archivos se hace mediante
> **URLs firmadas** (`createSignedUrl`) generadas desde el servidor con la
> service role key, o con políticas de Storage específicas. El cliente sube su
> comprobante a `comprobantes/<numero_pedido>/...` y el panel admin lo valida.

---

## Notas de seguridad (RLS)

- El **catálogo** (categorías, productos, variantes, inventario) es de
  **lectura pública**, pero solo expone productos con `estado = 'activo'`.
- Cada **cliente** solo puede ver/editar **sus propios** datos (direcciones,
  pedidos, items, pagos, comprobantes, saldos a favor), vinculados mediante
  `clientes.auth_user_id = auth.uid()`.
- Los **pedidos de invitado** (`es_invitado = true`) no son accesibles por RLS
  de cliente; se gestionan desde el servidor.
- Las tablas de **administración** (`usuarios_admin`, `movimientos_inventario`,
  `configuracion`) y todas las **escrituras administrativas** quedan **cerradas**
  para `anon`/`authenticated`. Se operan desde el servidor con la
  **`SUPABASE_SERVICE_ROLE_KEY`**, que **omite RLS**. Nunca expongas esa key al
  navegador.

---

## Variables de entorno

Definidas en `.env.local` (ver `.env.example` en la raíz):

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY` — cliente/navegador (sujeto a RLS).
- `SUPABASE_SERVICE_ROLE_KEY` — solo servidor (omite RLS). **Secreta.**
