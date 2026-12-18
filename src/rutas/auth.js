// Login, cierre de sesión, datos del usuario actual y cambio de contraseña.

import {
  crearHash,
  verificarContrasena,
  hashSimulado,
  validarNuevaContrasena,
  LONGITUD_MAXIMA,
} from "../lib/contrasenas.js";
import { crearSesion, borrarSesion, cookieSesion, cookieBorrada } from "../lib/sesiones.js";
import { json, error, isoAhora, leerJson } from "../lib/util.js";

const MAX_INTENTOS = 5;
const BLOQUEO_MS = 15 * 60 * 1000;
const MENSAJE_FALLO = "Usuario o contraseña incorrectos.";
const MENSAJE_BLOQUEO = "Cuenta bloqueada durante 15 minutos por demasiados intentos fallidos.";

// POST /api/login  { usuario, contrasena }
export async function login(request, env) {
  const datos = await leerJson(request);
  const usuario = typeof datos?.usuario === "string" ? datos.usuario.trim() : "";
  const contrasena = typeof datos?.contrasena === "string" ? datos.contrasena : "";
  if (!usuario || !contrasena || usuario.length > 100 || contrasena.length > LONGITUD_MAXIMA) {
    return error(MENSAJE_FALLO, 401);
  }

  const u = await env.DB.prepare(
    `SELECT id, hash_contrasena, sal, iteraciones, intentos_fallidos, bloqueado_hasta, activo
       FROM usuarios WHERE usuario = ?`
  )
    .bind(usuario)
    .first();

  // Usuario inexistente o desactivado: mismo mensaje y mismo tiempo que una contraseña mala.
  if (!u || u.activo !== 1) {
    await hashSimulado(contrasena);
    return error(MENSAJE_FALLO, 401);
  }

  if (u.bloqueado_hasta && u.bloqueado_hasta > isoAhora()) {
    return error(MENSAJE_BLOQUEO, 429);
  }

  const correcta = await verificarContrasena(contrasena, u.hash_contrasena, u.sal, u.iteraciones);

  if (!correcta) {
    // Suma el intento de forma atómica; al llegar a 5, bloquea 15 minutos y reinicia el contador.
    const fila = await env.DB.prepare(
      "UPDATE usuarios SET intentos_fallidos = intentos_fallidos + 1 WHERE id = ? RETURNING intentos_fallidos"
    )
      .bind(u.id)
      .first();
    if (fila.intentos_fallidos >= MAX_INTENTOS) {
      await env.DB.prepare("UPDATE usuarios SET intentos_fallidos = 0, bloqueado_hasta = ? WHERE id = ?")
        .bind(isoAhora(BLOQUEO_MS), u.id)
        .run();
      return error(MENSAJE_BLOQUEO, 429);
    }
    return error(MENSAJE_FALLO, 401);
  }

  await env.DB.prepare("UPDATE usuarios SET intentos_fallidos = 0, bloqueado_hasta = NULL WHERE id = ?")
    .bind(u.id)
    .run();
  const token = await crearSesion(env, u.id);
  return json({ ok: true }, 200, { "Set-Cookie": cookieSesion(token) });
}

// POST /api/logout
export async function logout(request, env, ctx) {
  await borrarSesion(env, ctx.sesionId);
  return json({ ok: true }, 200, { "Set-Cookie": cookieBorrada() });
}

// POST /api/sesion/renovar → la actividad ya la ha apuntado index.js al leer la sesión.
export async function renovar() {
  return json({ ok: true });
}

// GET /api/yo
export async function yo(request, env, ctx) {
  const { id, usuario, nombre, rol, debe_cambiar } = ctx.usuario;
  return json({ id, usuario, nombre, rol, debe_cambiar: debe_cambiar === 1 });
}

// POST /api/cambiar-contrasena  { actual, nueva }
export async function cambiarContrasena(request, env, ctx) {
  const datos = await leerJson(request);
  const actual = typeof datos?.actual === "string" ? datos.actual : "";
  const nueva = datos?.nueva;

  const problema = validarNuevaContrasena(nueva);
  if (problema) return error(problema, 400);
  if (nueva === actual) return error("La contraseña nueva debe ser distinta de la actual.", 400);

  const u = await env.DB.prepare("SELECT hash_contrasena, sal, iteraciones, debe_cambiar FROM usuarios WHERE id = ?")
    .bind(ctx.usuario.id)
    .first();
  if (actual.length > LONGITUD_MAXIMA || !(await verificarContrasena(actual, u.hash_contrasena, u.sal, u.iteraciones))) {
    return error("La contraseña actual no es correcta.", 400);
  }

  const { hash, sal, iteraciones } = await crearHash(nueva);
  // El cambio, el historial (sin hashes ni contraseñas) y el cierre de las demás sesiones van juntos.
  await env.DB.batch([
    env.DB.prepare(
      "UPDATE usuarios SET hash_contrasena = ?, sal = ?, iteraciones = ?, debe_cambiar = 0 WHERE id = ?"
    ).bind(hash, sal, iteraciones, ctx.usuario.id),
    env.DB.prepare(
      `INSERT INTO historial_cambios (usuario_id, accion, tabla, registro_id, antes_json, despues_json)
       VALUES (?, 'cambio_contrasena', 'usuarios', ?, ?, ?)`
    ).bind(
      ctx.usuario.id,
      ctx.usuario.id,
      JSON.stringify({ debe_cambiar: u.debe_cambiar }),
      JSON.stringify({ debe_cambiar: 0 })
    ),
    env.DB.prepare("DELETE FROM sesiones WHERE usuario_id = ? AND id != ?").bind(ctx.usuario.id, ctx.sesionId),
  ]);
  return json({ ok: true });
}
