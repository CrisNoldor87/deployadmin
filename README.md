# deployadmin — Backend API para Deploy OS

Backend oficial de **Deploy OS** conectado al frontend de **Deploy** (`deploydevs.vercel.app`). Administra:

1. **Finanzas Duales (Cuentas Personales + Caja Deploy):**
   - Responsabilidades fijas mensuales pre-cargadas (`Arriendo 400k`, `Servicios: Celular 23k, Energía 25k, Aseo 15k, Internet 20k, Google 20k`, `Tiqueteras mercado 400k`, `Hierbas aromáticas 70k` = `973.000 COP/mes`).
   - Saldos por cobrar asignados al arriendo de enero (`Luz Very 200k` + `Grupo Prisma Visión 350k` = `550.000 COP`).
   - Cuentas pendientes flexibles sin fecha límite (`Leo 300k` + `Libardo 175k` = `475.000 COP`).
2. **Motor Comercial y Ruta de Ventas:**
   - Ingeniería inversa para campaña de mediados de enero (**App Educativa RA** + **App Servicio de Ópticas**).
   - Pipeline CRM con la promesa de compra de **Spazio Vitale (`800k`)** y captura automática de leads desde la web.
3. **Módulo de Asesorías Académicas Personalizadas:**
   - Registro público de aspirantes (`POST /api/public/advisories/register`) con generación de código de radicado (`ASE-2027-XXXX`) y **envío automático de correo HTML de confirmación** al aspirante.
4. **Gestión de Proyectos y Ejecución Diaria ("Mi Día"):**
   - Priorización diaria de acciones comerciales + tareas técnicas (con hito de reserva de dominio propio a finales de enero mientras SEO permanece en *standby*).

## Ejecución local

```bash
npm install
npm run dev
```

Servidor disponible en `http://localhost:4000` (`GET /api/health`).

- **Acceso inicial Admin:** `crisaguirredev@gmail.com` / `Deploy2027!` (configurable en `.env` y editable desde el panel).
- **Base de datos:** Por defecto persiste localmente en `./data/deployadmin.sqlite` usando `node:sqlite` (Node 22+). Para producción en Vercel, define `DATABASE_URL` con tu cadena PostgreSQL (Neon o Supabase).
- **Confirmación por correo real (sin esperar al dominio propio):** Genera una *Contraseña de Aplicación* (16 caracteres) en tu cuenta de Google (`crisaguirredev@gmail.com`) y pégala en `SMTP_PASS` dentro de `.env`. Mientras `SMTP_PASS` esté vacío en desarrollo, el sistema envía mediante un buzón de prueba *Ethereal SMTP* y te muestra la vista previa exacta del correo HTML dentro del panel de Administración.
