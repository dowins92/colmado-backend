# Colmado en la nube

API de **Colmado** (KHRONOS DeV) construida con NestJS, Prisma y PostgreSQL. Cumple tres funciones:

1. **Sincroniza por internet** los equipos de cada negocio.
2. Permite **operar y consultar el negocio desde la web**, con las mismas reglas que las apps.
3. Es el **servicio de salva**: guarda una copia diaria de cada negocio para recuperarlo si hay un accidente.

## Cómo encaja con las apps

Las apps de Colmado (Android y Windows) siguen siendo el producto principal y **trabajan sin internet**.
La web es una alternativa y un respaldo.

- **Una sola base de PostgreSQL para todos los negocios.** Tiene las mismas tablas que las apps (esquema
  v14, generado de sus `.sq`), y cada fila lleva `business_id`. Toda consulta filtra por el negocio, y cada
  operación de un negocio se hace en su transacción con un cerrojo propio.
- **Las reglas de Colmado, en TypeScript** (`src/domain`). La numeración de documentos, las existencias por
  ubicación, el costo promedio, las transferencias con comprobante, la caja y el arqueo, el fiado, las
  devoluciones, la desagregación, la elaboración, los conteos y la auditoría funcionan como en las apps.
  También se explican los errores con los mismos textos.
- **La nube es un equipo más del negocio** (`CLM-NUBE`). Lo que se hace desde la web lleva su número de
  equipo (p. ej. `VEN-01-0001`) y llega a los móviles en su próxima sincronización.

### Sincronización

La nube habla el mismo protocolo que el «móvil principal» del local, con cada mensaje cifrado con la clave
del negocio (AES‑256‑GCM):

| Operación | Qué hace |
|---|---|
| `hello` | Devuelve el estado del negocio y los cursores. Registra el equipo. |
| `join` | Registra el equipo y le entrega la copia completa del negocio. |
| `sync` | Aplica los cambios del equipo y le devuelve los de la nube en un solo viaje. |
| `wait` | Espera a que haya cambios nuevos, para que lleguen al momento. |
| `seed` | El móvil de la dueña sube la copia completa al enlazar el negocio. |
| `backups` | Lista las copias guardadas del negocio. |
| `restore` | Devuelve la copia completa (de una copia guardada o la de ahora) para restaurar un equipo. |

Los cambios se mezclan con las mismas reglas que en las apps:

- **Último cambio gana**: datos maestros.
- **Solo se añade**: movimientos, líneas, pagos y auditoría.
- **El estado solo avanza**: documentos.

Cada movimiento que llega actualiza las existencias de la nube. Las existencias no viajan: cada equipo las
calcula a partir de los movimientos.

Para usar la nube, cada equipo presenta su **licencia** de Colmado (firma ECDSA). La nube rechaza las
licencias vencidas, las de otro equipo y las alteradas.

### Salva

- **Copia diaria:** una copia completa de cada negocio al día, si hubo cambios. Se guardan
  `BACKUP_KEEP_DAYS` días.
- **Copia manual:** las que pida la dueña. Se guardan las últimas 10.
- **Formato:** cada copia es el mismo paquete que viaja entre equipos, comprimido en gzip.
- **Recuperar un equipo:** un equipo nuevo o reiniciado recupera el negocio tal como estaba ese día con
  `restore`.
- **Descargar:** la copia también se puede descargar desde la web.

## Puesta en marcha

```bash
npm install
cp .env.example .env          # y completar DATABASE_URL, JWT_SECRET…
npx prisma generate
npx prisma migrate deploy     # crea las tablas de Colmado y la secuencia sync_seq
npm run start:dev
```

La documentación interactiva (Swagger) queda en `http://localhost:3000/api`.

## Endpoints

Unidades de las respuestas:
- importes en **céntimos** de la moneda base;
- cantidades en **milésimas** de su unidad;
- fechas en **milisegundos** desde 1970.

Desde la web se actúa como la administradora del negocio. Un error de negocio responde `400` con el motivo
en español.

### Cuenta y negocios
- `POST /auth/register`, `POST /auth/login`, `GET /auth/me`.
- `POST /businesses/link`: enlaza un negocio desde la app de la dueña. Recibe el id del negocio, su clave
  de sincronización y el código y la licencia del equipo.
- `GET /businesses`, `GET /businesses/:id`: negocios de la cuenta y sus equipos.

### Operar el negocio (`/businesses/:id/...`, con token)

**Catálogo**
- `products`: crear y cambiar; también:
  - `/:productId/active`;
  - `/:productId/price`;
  - `/:productId/cost-history`;
  - `/:productId/unbundle` (desagregación).
- `units`, `categories`, `reasons`.
- `cuban-market`: catálogo del mercado cubano, de un solo uso.
- `settings`: ajustes del almacén y del negocio:
  - existencias negativas y mínimo por defecto;
  - confirmación de transferencias;
  - método de costo y márgenes;
  - recargo por transferencia;
  - prefijos de documentos.

**Almacén**
- `operations`: entradas (también en divisas), salidas, mermas, consumo interno, devolución a proveedor y
  transferencias. También:
  - `operations/issue-unbundled`: salida desagregando cajas;
  - `operations/unbundle`: desagregar.
- `documents`: lista, detalle, `/:documentId/cancel` y `/:documentId/receive`.
- `suppliers`.
- `purchase-orders`, con `receive` y `cancel`.
- `supply-requests`, con `serve` y `reject`.
- `counts`: conteo físico (abrir, anotar, cerrar con ajuste, cancelar).

**Ventas y caja**
- `sales`:
  - vender: efectivo (también en divisas), transferencia con código y móvil, tarjeta, fiado o mixto;
  - la lista con su resumen;
  - anular: `/:saleId/cancel`;
  - devoluciones: `/:saleId/returnable` y `/:saleId/returns`.
- `returns`.
- `cash-sessions`: abrir, arqueo, cerrar e IPV (`/:sessionId/ipv`).
- `customers`: clientes, su cuenta y sus abonos (`/:customerId/payments`); anular un abono con
  `customer-payments/:id/cancel`.
- `currency-purchases`: compra de divisas.

**Elaboración**
- `recipes`: fichas de costo, con:
  - `apply-price`;
  - `needs`;
  - `produce`.
- `production/send`: enviar a un área de venta.
- `production`: reporte del período.

**Administración**
- `locations`: con las reglas para eliminar.
- `currencies`: con su historial de tasas.
- `users`: vendedores y elaboradores, con su PIN (compatible con las apps), permisos y áreas.
- `audit`.

**Consultas**
- `dashboard`, `stock`, `kardex`, `reports/period`, `alerts`.

**Salva**
- `GET backups`, `POST backups` (copia ahora), `GET backups/:backupId/download`.

### Equipos (sin token, con mensaje cifrado)
- `POST /sync/:businessId/:op`: el cuerpo es el mensaje cifrado (`application/octet-stream`).

## Estructura

```
src/
├── auth/         # Cuentas de las dueñas (correo, contraseña, JWT)
├── businesses/   # Enlace de negocios con la cuenta
├── cloud/        # Endpoints de la web: operar y consultar cada negocio, y la salva
├── domain/       # Las reglas de Colmado (inventario, catálogo, almacén, ventas, caja, elaboración…)
├── data/         # La base única: tablas de Colmado por negocio (tables.ts) y transacciones (db.ts)
├── backups/      # Servicio de salva (copias diarias y manuales)
├── sync/         # Protocolo de sincronización, reglas de mezcla, cifrado y licencias
├── prisma/       # Cliente de Prisma (cuentas, negocios, equipos y copias)
└── main.ts
```

Modelo de datos (`prisma/schema.prisma`):
- **Account**: la cuenta de la dueña.
- **Business**: el negocio, con su clave de sincronización.
- **Device**: cada equipo, con su licencia y su cursor.
- **Backup**: las copias guardadas.
- **Tablas de Colmado** (`product`, `document`, `stock`…): las de las apps, con `business_id` y `sync_seq`.

Si la app cambia sus tablas, hay que regenerar `tables.ts` y los modelos de Prisma a partir de sus `.sq` y
añadir una migración.

## Pruebas

```bash
npm test                                          # formato, cifrado, mezcla y licencias
TEST_DATABASE_URL=postgresql://… npm test         # además, las reglas de negocio contra PostgreSQL
```

Con `TEST_DATABASE_URL`, las pruebas recorren el negocio completo en una base de prueba (cada ejecución usa
un negocio nuevo):
- entradas con costo promedio y en divisas;
- salidas;
- caja y ventas con recargo;
- comprobante de transferencia único;
- fiado y abonos;
- devoluciones;
- anulaciones;
- transferencias por confirmar;
- conteo;
- desagregación;
- elaboración;
- usuarios;
- sincronización de lo hecho en la nube;
- reportes.

## Variables de entorno

Ver `.env.example`.
