# Colmado en la nube

API de **Colmado** (KHRONOS DeV) construida con NestJS, Prisma y PostgreSQL. Cumple dos funciones:

1. **Sincroniza por internet** los equipos de cada negocio.
2. Ofrece **consultas de solo lectura** para el panel web de la dueña.

## Cómo encaja con las apps

Las apps de Colmado (Android y Windows) **trabajan sin internet**: cada equipo guarda todo el negocio en su
propia base y, en la Wi‑Fi del local, se sincroniza con los demás.

La nube habla **el mismo protocolo** que el «móvil principal» del local:

| Operación | Qué hace |
|---|---|
| `hello` | Devuelve el estado del negocio y los cursores. Registra el equipo. |
| `join` | Registra el equipo y le entrega la copia completa del negocio. |
| `sync` | Aplica los cambios del equipo y le devuelve los de la nube en un solo viaje. |
| `wait` | Espera a que haya cambios nuevos, para que lleguen al momento. |

Cada mensaje va **cifrado** (AES‑256‑GCM) con la clave del negocio, la misma que calculan todos sus equipos.
Los cambios se mezclan con las mismas reglas que en las apps:

- **Último cambio gana**: datos maestros.
- **Solo se añade**: movimientos, líneas, pagos y auditoría.
- **El estado solo avanza**: documentos.

Así los equipos de locales distintos, o la dueña fuera de la tienda, reciben los cambios por internet. La
venta sin conexión sigue funcionando igual.

Para usar la nube, cada equipo presenta su **licencia** de Colmado (firma ECDSA). La nube rechaza las
licencias vencidas, las de otro equipo y las alteradas.

## Puesta en marcha

```bash
npm install
cp .env.example .env          # y completar DATABASE_URL, JWT_SECRET…
npx prisma generate
npx prisma migrate deploy     # crea las tablas y la secuencia sync_seq
npm run start:dev
```

La documentación interactiva (Swagger) queda en `http://localhost:3000/api`.

## Endpoints

### Cuenta de la dueña
- `POST /auth/register`: crea la cuenta con correo, contraseña y nombre.
- `POST /auth/login`: devuelve el token (Bearer) para el resto de las peticiones.
- `GET /auth/me`: la cuenta con la que se entró.

### Negocios (con token)
- `POST /businesses/link`: enlaza un negocio con la cuenta desde la app de la dueña. Recibe el id del negocio, su clave de sincronización y el código y la licencia del equipo.
- `GET /businesses`, `GET /businesses/:id`: los negocios de la cuenta y sus equipos.
- `GET /businesses/:id/locations`: almacenes, áreas de venta y de elaboración.
- `GET /businesses/:id/products`: productos con su existencia total.
- `GET /businesses/:id/stock?locationId=`: existencias por producto y ubicación, calculadas con los movimientos.
- `GET /businesses/:id/sales?from=&to=&locationId=`: ventas del período, con sus pagos.
- `GET /businesses/:id/summary?from=&to=`: ventas, devoluciones, formas de pago, ventas por área y cajas abiertas.
- `GET /businesses/:id/cash-sessions?from=&to=`: cajas y cierres, con su arqueo.

Unidades de las respuestas:
- importes en **céntimos** de la moneda base;
- cantidades en **milésimas** de su unidad;
- fechas en **milisegundos** desde 1970.

### Equipos (sin token, con mensaje cifrado)
- `POST /sync/:businessId/:op`: el cuerpo es el mensaje cifrado (`application/octet-stream`); `op` es `hello`, `join`, `sync` o `wait`.

## Estructura

```
src/
├── auth/         # Cuentas de las dueñas (correo, contraseña, JWT)
├── businesses/   # Enlace de negocios y consultas para el panel
├── sync/         # Protocolo de sincronización, reglas de mezcla, cifrado y licencias
├── prisma/       # Acceso a PostgreSQL
└── main.ts
```

Modelo de datos (`prisma/schema.prisma`):
- **Account**: la cuenta de la dueña.
- **Business**: el negocio, con su clave de sincronización.
- **Device**: cada equipo, con su licencia y su cursor.
- **SyncRow**: las filas de cada tabla del negocio, tal como viajan, con su número de cambio.

## Pruebas

```bash
npm test
```

Las pruebas cubren el formato de los paquetes, el cifrado, las reglas de mezcla del hub y las licencias.

## Variables de entorno

Ver `.env.example`.
