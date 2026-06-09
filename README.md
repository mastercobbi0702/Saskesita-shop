# Saskesita-shop

Tienda en línea a la medida de **Saskesita** — coleccionables japoneses (figuras, blind box, ternurines, peluches, snacks, ropa, mangas). Acapulco, México.

## Estructura del proyecto

```
saskesitashop/
├── saskesita/        → la aplicación (Next.js 16 + Supabase + Tailwind v4)
├── maquetas/         → propuesta de diseño (maquetas HTML, capturas, PDF)
└── Levantamiento de Requerimientos ... .docx
```

## Stack

- **Next.js 16** (App Router) · **React 19** · **TypeScript**
- **Tailwind CSS v4** (tokens de la "Dirección C — Editorial / Premium")
- **Supabase** (PostgreSQL + Auth + Storage, con RLS)
- **Mercado Pago** (pagos), **Resend** (correo) — pendientes de integrar

## Desarrollo local

```bash
cd saskesita
npm install
cp .env.example .env.local   # y rellena las llaves de Supabase
npm run dev
```

## Estado

MVP en construcción por iteraciones. Iteración 1 (cimientos: diseño, Auth + RBAC + 2FA, modelo de datos) completada. Siguiente: catálogo e inventario.

---
🤖 Desarrollado con [Claude Code](https://claude.com/claude-code)
