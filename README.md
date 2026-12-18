# Transferencias Clínica

**App web para que una clínica de psicología registre las transferencias de sus pacientes, archive los justificantes y sepa en todo momento quién está al día y quién debe.**

Proyecto real, en uso en una clínica. Esta es una **copia pública anonimizada**: el nombre, el logo y todos los datos que aparecen (pacientes, importes, justificantes) son inventados.

![Inicio con el resumen del mes](docs/capturas/02-inicio.png)

---

## El problema

Los pacientes pagan las sesiones por transferencia y mandan la captura del justificante por WhatsApp. A final de mes había que revisarlo todo a mano: quién había pagado, cuánto, de qué mes, quién debía dinero… con las capturas repartidas entre chats y carpetas.

## La solución

Una app sencilla, pensada para la persona de administración:

1. El paciente manda la captura como siempre.
2. Administración registra el pago en un formulario de pocos campos y adjunta la captura.
3. La app archiva el justificante, lo asocia al paciente y al mes, y calcula automáticamente lo esperado, lo pagado y el saldo de cada paciente.

Sin instalar nada: funciona en el navegador de **Windows y Mac**, y se puede instalar como app (PWA).

## Funciones

- **Pagos**: alta rápida, edición, buscador, filtro por estado y selector de mes.
- **Justificantes** (imagen o PDF) guardados en almacenamiento privado, con **aviso de duplicados** (mismo archivo o mismo pago repetido).
- **Estados de revisión**: Pendiente → Revisado → Cuadrado con el banco.
- **Historial de cambios** de cada pago: quién cambió qué y cuándo.
- **Papelera**: nada se borra; los pagos se anulan con motivo y se pueden restaurar.
- **Pacientes** con tarifa por sesión y «pagado por» (cuando paga un familiar).
- **Sesiones del mes**: sesiones esperadas por paciente, lo esperado, lo pagado y el **saldo acumulado** (los pagos que llegan un mes tarde se compensan solos).
- **Registro por paciente** mes a mes.
- **Resumen de pagos en PDF** con los datos de la clínica (documento informativo, no factura).
- **Inicio** con el resumen del mes: total cobrado, pagos por revisar y pacientes con importe pendiente.
- **Usuarios y roles**: administración (todo) y lectura (solo consulta).
- **Avisos de seguridad** para importes poco habituales (pagos > 300 €, tarifas > 150 €).
- Cierre de sesión automático tras 30 minutos de inactividad.
- Estilos de impresión cuidados.

## Capturas

| | |
|---|---|
| ![Login](docs/capturas/01-login.png) | ![Pagos](docs/capturas/03-pagos.png) |
| **Acceso** | **Pagos del mes con estados** |
| ![Justificante](docs/capturas/04-justificante.png) | ![Historial](docs/capturas/05-historial.png) |
| **Visor del justificante** | **Historial de cambios de un pago** |
| ![Registro del paciente](docs/capturas/06-registro-paciente.png) | ![Sesiones del mes](docs/capturas/07-sesiones-del-mes.png) |
| **Registro del paciente** | **Sesiones del mes y saldo acumulado** |
| ![Resumen PDF](docs/capturas/08-resumen-pdf.png) | ![Papelera](docs/capturas/09-papelera.png) |
| **Resumen de pagos (PDF)** | **Papelera con restaurar** |

## Tecnologías

| Parte | Tecnología |
|---|---|
| Servidor / API | [Cloudflare Workers](https://developers.cloudflare.com/workers/) (JavaScript) |
| Base de datos | [Cloudflare D1](https://developers.cloudflare.com/d1/) (SQLite), en la UE |
| Archivos | [Cloudflare R2](https://developers.cloudflare.com/r2/), bucket privado en la UE |
| Acceso | [Cloudflare Access](https://developers.cloudflare.com/cloudflare-one/policies/access/) (código por correo) + login propio |
| Interfaz | HTML, CSS y JavaScript **sin framework** (módulos ES) |
| App instalable | PWA (manifest + service worker) |
| Herramientas | Wrangler, Node.js |

**Coste de funcionamiento: 0 € al mes** (plan gratuito de Cloudflare, sin dominio propio).

## Arquitectura

```
Navegador (Windows / Mac, PWA)
        │
        ▼
Cloudflare Access ── 1.ª puerta: solo correos autorizados (código por email)
        │
        ▼
Cloudflare Worker ── sirve la interfaz (/public) y la API (/api/*)
        │            · login propio, sesiones y roles
        │            · validación de datos y archivos
        ├──────────► D1 (UE): usuarios, sesiones, pacientes, pagos,
        │                     sesiones esperadas, historial, datos de la clínica
        └──────────► R2 (UE, privado): justificantes/<año-mes>/<id>
```

```
src/          Worker: index.js (rutas) + lib/ (contraseñas, sesiones, importes…) + rutas/
public/       Interfaz: index.html, css/, js/ (una vista por pantalla), PWA
migrations/   Esquema de la base de datos (D1)
scripts/      crear-admin.js (crea el primer usuario sin guardar la contraseña en ningún archivo)
tests/        ~500 comprobaciones automáticas contra un servidor y una base temporales
```

## Seguridad y privacidad

Son datos de pago de pacientes de una clínica, así que la seguridad se trató como prioridad desde el diseño:

- **Dos puertas**: Cloudflare Access delante de todo y, después, usuario y contraseña propios de la app.
- Contraseñas con **PBKDF2-SHA256** (100 000 iteraciones) y sal aleatoria; nunca se guardan en claro. Cambio obligatorio en el primer acceso.
- **Bloqueo** de 15 minutos tras 5 intentos fallidos.
- Cookie de sesión `__Host-`, `HttpOnly`, `Secure`, `SameSite=Strict`; en la base solo se guarda el SHA-256 del token.
- **Permisos comprobados en el servidor** (no solo ocultando botones).
- Cabeceras de seguridad: CSP estricta, `X-Frame-Options: DENY`, `nosniff`, `no-referrer`.
- Justificantes en un bucket **privado**, servidos solo a usuarios con sesión; se comprueba tipo y tamaño de cada archivo.
- Datos alojados en la **Unión Europea** (D1 y R2 con jurisdicción UE), pensando en el RGPD.
- El service worker **no guarda datos de pacientes**, solo la «carcasa» de la app.
- Ningún secreto en el código: los identificadores reales de Cloudflare no están en este repositorio.

## Cómo ejecutarlo en local

Necesitas [Node.js](https://nodejs.org/) 20 o superior. No hace falta cuenta de Cloudflare para probarlo en tu ordenador: Wrangler simula D1 y R2 en local.

```bash
# 1. Instalar dependencias
npm install

# 2. Crear las tablas en la base de datos local
npx wrangler d1 migrations apply clinica-db --local

# 3. Crear el usuario administrador "admin" (te pide una contraseña de 12+ caracteres)
npm run crear-admin-local

# 4. Arrancar la app
npm run dev
```

Abre <http://localhost:8787> y entra con `admin` y la contraseña que hayas elegido.

Pruebas automáticas (usan una base temporal en el puerto 8788, no tocan la tuya):

```bash
npm test
```

### Publicarlo en tu cuenta de Cloudflare (opcional)

1. `npx wrangler d1 create clinica-db --jurisdiction eu` y copia el `database_id` en `wrangler.jsonc`.
2. Activa R2 en el panel y crea el bucket: `npx wrangler r2 bucket create clinica-justificantes --jurisdiction eu`.
3. `npx wrangler d1 migrations apply clinica-db --remote`
4. `npm run crear-admin` (crea el admin en la base remota).
5. `npm run deploy`
6. Protege la dirección con Cloudflare Access (Zero Trust → Access → Applications).

## Lo que aprendí

- **Diseñar con quien lo va a usar**: el formulario de pago se quedó en seis campos porque así lo hace la persona de administración en el día a día.
- **Cloudflare de punta a punta**: Workers, D1, R2, Access y despliegue con Wrangler.
- **Seguridad práctica**: hash de contraseñas, sesiones, cookies seguras, CSP y permisos en el servidor.
- **«Nada se borra»**: papelera, historial de cambios y anular en vez de borrar, para que los números siempre cuadren y haya trazabilidad.
- **Pruebas automáticas** con un servidor y una base de datos temporales, para no romper nada al añadir funciones.
- **PWA** sin frameworks y compatible con Safari en Mac.
- **Trabajar con IA (Claude Code)** como compañero de desarrollo: plan por fases, pasos pequeños y pruebas después de cada uno.

---

## English summary

**Transferencias Clínica** is a web app for a psychology clinic to log patients' bank transfers, archive payment receipts (images/PDF) and track monthly balances per patient. Built with **Cloudflare Workers, D1, R2 and Access**, plain HTML/CSS/JS (no framework), installable as a PWA. Features include duplicate detection, review states, full change history, a recycle bin instead of deletes, admin/read-only roles, PDF payment summaries and ~500 automated checks. This is an anonymized public copy of a real project: all names and data shown are fictitious.

Run locally: `npm install` → `npx wrangler d1 migrations apply clinica-db --local` → `npm run crear-admin-local` → `npm run dev` → <http://localhost:8787>.

## Licencia

© 2026 Joan (Nivorak). **Todos los derechos reservados.** El código se puede consultar como muestra de trabajo, pero no copiar, usar ni distribuir sin permiso. Ver [LICENSE](LICENSE).

---

Hecho por **Joan** · [Nivorak](https://github.com/Nivorakk)
