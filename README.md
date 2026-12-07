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
   - `APP_PASSWORD` = una contraseña (recomendado: sin esto cualquiera con el enlace puede usar la app)
5. Despliega. El navegador pedirá usuario (cualquiera) y la contraseña.

Nota: en el plan gratuito de Render el servicio se duerme tras unos minutos sin uso y tarda en despertar; los datos no se pierden porque viven en Neon.

## API
`GET /api/estado` · `POST /api/mesas/:id/{iniciar|agregar|quitar|cobrar|anular}` · `PUT /api/mesas/:id/split`
`POST|PUT|DELETE /api/productos` · `PUT /api/ajustes` · `GET|DELETE /api/ventas`
