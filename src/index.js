// Worker principal de Transferencias Clínica.
// Regla de oro: nunca escribir datos de pacientes en console.log ni en errores.

import { error, CABECERAS_SEGURIDAD } from "./lib/util.js";
import { leerSesion } from "./lib/sesiones.js";
import * as auth from "./rutas/auth.js";
import * as usuarios from "./rutas/usuarios.js";
import * as pacientes from "./rutas/pacientes.js";
import * as pagos from "./rutas/pagos.js";
import * as justificantes from "./rutas/justificantes.js";
import * as registro from "./rutas/registro.js";
import * as resumen from "./rutas/resumen.js";
import * as clinica from "./rutas/clinica.js";
import * as documentos from "./rutas/documentos.js";

// Tabla de rutas de la API. "acceso" decide quién puede entrar, y se comprueba aquí, en el Worker:
//   publica  → cualquiera (solo el login)
//   sesion   → con sesión, aunque tenga que cambiar la contraseña
//   lectura  → con sesión y contraseña ya cambiada (roles admin y lectura)
//   admin    → solo rol admin
const RUTAS = [
  { metodo: "POST", ruta: "/api/login", acceso: "publica", accion: auth.login },
  { metodo: "POST", ruta: "/api/logout", acceso: "sesion", accion: auth.logout },
  { metodo: "GET", ruta: "/api/yo", acceso: "sesion", accion: auth.yo },
  { metodo: "POST", ruta: "/api/cambiar-contrasena", acceso: "sesion", accion: auth.cambiarContrasena },
  // "Seguir conectado" y avisos de actividad del navegador: solo apunta la actividad.
  { metodo: "POST", ruta: "/api/sesion/renovar", acceso: "sesion", renovar: true, accion: auth.renovar },

  { metodo: "GET", ruta: "/api/usuarios", acceso: "admin", accion: usuarios.listar },
  { metodo: "POST", ruta: "/api/usuarios", acceso: "admin", accion: usuarios.crear },
  { metodo: "POST", ruta: "/api/usuarios/:id/desactivar", acceso: "admin", accion: usuarios.desactivar },
  { metodo: "POST", ruta: "/api/usuarios/:id/activar", acceso: "admin", accion: usuarios.activar },
  { metodo: "POST", ruta: "/api/usuarios/:id/restablecer", acceso: "admin", accion: usuarios.restablecer },

  { metodo: "GET", ruta: "/api/pacientes", acceso: "lectura", accion: pacientes.listar },
  { metodo: "POST", ruta: "/api/pacientes", acceso: "admin", accion: pacientes.crear },
  { metodo: "PUT", ruta: "/api/pacientes/:id", acceso: "admin", accion: pacientes.editar },
  { metodo: "GET", ruta: "/api/pacientes/:id/registro", acceso: "lectura", accion: registro.ver },
  { metodo: "POST", ruta: "/api/pacientes/:id/sesiones", acceso: "admin", accion: registro.guardarSesiones },
  { metodo: "GET", ruta: "/api/pacientes/:id/sesiones/historial", acceso: "lectura", accion: registro.historialSesiones },
  { metodo: "GET", ruta: "/api/pacientes/:id/resumen-pagos", acceso: "lectura", accion: documentos.resumenPagos },
  { metodo: "GET", ruta: "/api/registro/:mes", acceso: "lectura", accion: registro.verMes },
  { metodo: "GET", ruta: "/api/resumen", acceso: "lectura", accion: resumen.ver },
  { metodo: "GET", ruta: "/api/clinica", acceso: "lectura", accion: clinica.ver },
  { metodo: "PUT", ruta: "/api/clinica", acceso: "admin", accion: clinica.guardar },
  { metodo: "GET", ruta: "/api/clinica/historial", acceso: "admin", accion: clinica.historial },
  { metodo: "GET", ruta: "/api/pagos", acceso: "lectura", accion: pagos.listar },
  { metodo: "POST", ruta: "/api/pagos", acceso: "admin", accion: pagos.crear },
  { metodo: "PUT", ruta: "/api/pagos/:id", acceso: "admin", accion: pagos.editar },
  { metodo: "POST", ruta: "/api/pagos/:id/estado", acceso: "admin", accion: pagos.cambiarEstado },
  { metodo: "GET", ruta: "/api/pagos/:id/historial", acceso: "lectura", accion: pagos.historial },
  { metodo: "POST", ruta: "/api/pagos/:id/anular", acceso: "admin", accion: pagos.anular },
  { metodo: "POST", ruta: "/api/pagos/:id/restaurar", acceso: "admin", accion: pagos.restaurar },
  { metodo: "GET", ruta: "/api/papelera", acceso: "admin", accion: pagos.listarPapelera },
  { metodo: "GET", ruta: "/api/pagos/:id/justificante", acceso: "lectura", accion: justificantes.ver },
  { metodo: "PUT", ruta: "/api/pagos/:id/justificante", acceso: "admin", accion: justificantes.subir },
  { metodo: "POST", ruta: "/api/pagos/:id/justificante/eliminar", acceso: "admin", accion: justificantes.eliminar },
  { metodo: "POST", ruta: "/api/justificantes/comprobar", acceso: "admin", accion: justificantes.comprobar },
];

// Compara "/api/pacientes/:id" con "/api/pacientes/7" y devuelve { id: "7" }, o null.
function encajar(patron, ruta) {
  const a = patron.split("/");
  const b = ruta.split("/");
  if (a.length !== b.length) return null;
  const params = {};
  for (let i = 0; i < a.length; i++) {
    if (a[i].startsWith(":")) params[a[i].slice(1)] = decodeURIComponent(b[i]);
    else if (a[i] !== b[i]) return null;
  }
  return params;
}

async function atenderApi(request, env, url) {
  // Defensa extra contra peticiones desde otras webs (además de SameSite=Strict).
  const origen = request.headers.get("Origin");
  if (request.method !== "GET" && origen && origen !== url.origin) {
    return error("Origen no permitido.", 403);
  }

  let encontrada = null;
  let rutaExiste = false;
  for (const r of RUTAS) {
    const params = encajar(r.ruta, url.pathname);
    if (!params) continue;
    rutaExiste = true;
    if (r.metodo === request.method) {
      encontrada = { ...r, params };
      break;
    }
  }
  if (!encontrada) return error(rutaExiste ? "Método no permitido." : "No encontrado.", rutaExiste ? 405 : 404);

  const ctx = { params: encontrada.params };

  if (encontrada.acceso !== "publica") {
    const sesion = await leerSesion(request, env, { renovar: encontrada.renovar === true });
    if (sesion?.caducada === "inactividad") {
      return error("La sesión se ha cerrado tras 30 minutos sin actividad. Vuelve a entrar.", 401, { motivo: "inactividad" });
    }
    if (!sesion) return error("Tu sesión ha caducado. Vuelve a entrar.", 401);
    ctx.sesionId = sesion.sesionId;
    ctx.usuario = sesion.usuario;

    if (encontrada.acceso !== "sesion" && ctx.usuario.debe_cambiar === 1) {
      return error("Tienes que cambiar la contraseña antes de continuar.", 403, { debe_cambiar: true });
    }
    if (encontrada.acceso === "admin" && ctx.usuario.rol !== "admin") {
      return error("No tienes permiso para hacer esto.", 403);
    }
  }

  return encontrada.accion(request, env, ctx);
}

// Sirve /sw.js con la versión publicada dentro. Cada "npm run deploy" cambia el identificador,
// el archivo cambia y el navegador instala el service worker nuevo (y avisa de la actualización).
async function servirServiceWorker(request, env) {
  const original = await env.ASSETS.fetch(new Request(new URL("/sw.js", request.url)));
  if (!original.ok) return original;
  const version = String(env.VERSION_APP?.id || "dev").replace(/[^A-Za-z0-9-]/g, "");
  const codigo = (await original.text()).replaceAll("__VERSION__", version);
  return new Response(codigo, {
    headers: {
      "Content-Type": "text/javascript; charset=utf-8",
      "Cache-Control": "no-cache",
      ...CABECERAS_SEGURIDAD,
    },
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/sw.js") return servirServiceWorker(request, env);

    if (url.pathname.startsWith("/api/")) {
      try {
        return await atenderApi(request, env, url);
      } catch (e) {
        // Solo el tipo de error: nunca el mensaje completo, que podría llevar datos.
        console.error("Error interno en la API:", e?.name || "desconocido");
        return error("Ha ocurrido un error. Inténtalo de nuevo.", 500);
      }
    }

    // Todo lo demás son archivos estáticos de /public (la carcasa de la app, sin datos).
    return env.ASSETS.fetch(request);
  },
};
