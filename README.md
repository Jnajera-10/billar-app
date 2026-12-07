# Gestión de Billar

Mesas con cobro por tiempo, bar/productos, división de la cuenta y ventas.
Node.js + Express + PostgreSQL (Neon). Las tablas se crean solas al arrancar.

## 1. Base de datos en Neon
1. Crea un proyecto en https://neon.tech
2. En **Connect** copia la *connection string* (termina en `?sslmode=require`).

## 2. Probar en tu computador (opcional)
```bash
npm install
cp .env.example .env     # pega tu DATABASE_URL
export $(grep -v '^#' .env | xargs)
npm start                # http://localhost:3000
```

## 3. Subir a Render
1. Sube esta carpeta a un repositorio de GitHub.
2. En Render: **New > Web Service**, conecta el repositorio.
3. Configura:
   - Runtime: **Node**
   - Build Command: `npm install`
   - Start Command: `npm start`
4. En **Environment** agrega:
   - `DATABASE_URL` = tu cadena de Neon
   - `ADMIN_PASSWORD` = la clave del primer usuario (mínimo 6 caracteres). Si ya tenías `APP_PASSWORD`, también sirve.
   - `ADMIN_USER` (opcional) = nombre del primer usuario, por defecto `admin`
5. Despliega y entra con ese usuario. Desde la pestaña **Usuarios** (rol dueño) creas cajeros y cambias claves.

## Finanzas
Pestaña solo para el dueño: ingresos y gastos del mes, ganancia o pérdida, saldo disponible, cuentas por cobrar y pagar y gráficos. Los cobros de mesas se suman solos; los demás ingresos y gastos se registran a mano.

## Ingresos y gastos
Registro con categoría y método de pago, comprobantes (imagen o PDF, máximo 2 MB, guardados en la base de datos) e historial con filtros.

## Inventario
Productos, entradas y salidas, costo promedio ponderado, alertas de stock bajo y kardex. Las existencias solo cambian con movimientos (incluidas las ventas en las mesas).

## Cuentas por cobrar y pagar
Deudas de clientes y con proveedores, abonos parciales, vencimientos (alerta 7 días antes) y fiado al cobrar una mesa.

## Contabilidad
PUC básico (puedes agregar cuentas), asientos automáticos y manuales, libro diario, libro mayor, balance de prueba, estado de resultados y balance general. Es una herramienta de apoyo: revísala con un contador.

## Instalar en el celular
Android (Chrome): botón **Instalar app**, o menú ⋮ > Instalar app / Añadir a pantalla de inicio. iPhone (Safari): Compartir > **Añadir a pantalla de inicio**. Requiere HTTPS (Render ya lo da) e internet para usarla.

Roles: el **dueño** ve todo; el **cajero** solo opera las mesas.

Nota: en el plan gratuito de Render el servicio se duerme tras unos minutos sin uso y tarda en despertar; los datos no se pierden porque viven en Neon.

## API
`GET /api/estado` · `POST /api/mesas/:id/{iniciar|agregar|quitar|cobrar|anular}` · `PUT /api/mesas/:id/split`
`POST|PUT|DELETE /api/productos` · `PUT /api/ajustes` · `GET|DELETE /api/ventas`
