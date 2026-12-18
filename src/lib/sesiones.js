// Sesiones con cookie HttpOnly, Secure y SameSite=Strict que caduca a las 8 horas.
// En la base de datos solo se guarda el SHA-256 del token, nunca el token en claro.

import { isoAhora } from "./util.js";

export const NOMBRE_COOKIE = "__Host-app_sesion";
export const DURACION_SESION_MS = 8 * 60 * 60 * 1000;
// El navegador cierra la sesión a los 30 min sin actividad; el servidor da 1 min de margen
// porque el navegador avisa de la actividad como mucho una vez por minuto.
export const INACTIVIDAD_MS = 31 * 60 * 1000;
// Para no escribir en D1 en cada petición, la actividad se apunta como mucho cada 30 s.
const REFRESCO_ACTIVIDAD_MS = 30 * 1000;

async function sha256Hex(texto) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texto));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function tokenAleatorio() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let texto = "";
  for (const b of bytes) texto += String.fromCharCode(b);
  return btoa(texto).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function leerCookie(request) {
  const cabecera = request.headers.get("Cookie") || "";
  for (const parte of cabecera.split(";")) {
    const [nombre, ...resto] = parte.trim().split("=");
    if (nombre === NOMBRE_COOKIE) return resto.join("=");
  }
  return null;
}

// Cookie "de sesión" (sin Max-Age ni Expires): el navegador la borra al cerrarse, para que
// en un ordenador compartido la siguiente persona no encuentre la sesión abierta.
// Aunque el navegador no se cierre, el servidor la da por caducada a las 8 horas (columna expira).
export function cookieSesion(token) {
  return `${NOMBRE_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict`;
}

export function cookieBorrada() {
  return `${NOMBRE_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;
}

// Crea la sesión en D1 y devuelve el token para la cookie.
export async function crearSesion(env, usuarioId) {
  const token = tokenAleatorio();
  const id = await sha256Hex(token);
  await env.DB.batch([
    env.DB.prepare("DELETE FROM sesiones WHERE expira < ?").bind(isoAhora()), // limpieza de caducadas
    env.DB.prepare("INSERT INTO sesiones (id, usuario_id, expira, ultima_actividad) VALUES (?, ?, ?, ?)").bind(
      id,
      usuarioId,
      isoAhora(DURACION_SESION_MS),
      isoAhora()
    ),
  ]);
  return token;
}

// Devuelve:
//   { sesionId, usuario }        si la cookie es válida (y apunta la actividad),
//   { caducada: "inactividad" }  si lleva más de 30 min sin uso,
//   null                         si no hay sesión válida por cualquier otro motivo.
// Con renovar = true se apunta la actividad siempre (botón "Seguir conectado").
export async function leerSesion(request, env, { renovar = false } = {}) {
  const token = leerCookie(request);
  if (!token || token.length > 100) return null;
  const sesionId = await sha256Hex(token);
  const fila = await env.DB.prepare(
    `SELECT s.expira, s.creada, s.ultima_actividad, u.id, u.usuario, u.nombre, u.rol, u.debe_cambiar, u.activo
       FROM sesiones s JOIN usuarios u ON u.id = s.usuario_id
      WHERE s.id = ?`
  )
    .bind(sesionId)
    .first();
  if (!fila) return null;

  const ahora = isoAhora();
  const ultima = fila.ultima_actividad || fila.creada;
  const inactiva = ultima <= isoAhora(-INACTIVIDAD_MS);
  if (fila.expira <= ahora || fila.activo !== 1 || inactiva) {
    await env.DB.prepare("DELETE FROM sesiones WHERE id = ?").bind(sesionId).run();
    return inactiva ? { caducada: "inactividad" } : null;
  }

  if (renovar || ultima <= isoAhora(-REFRESCO_ACTIVIDAD_MS)) {
    await env.DB.prepare("UPDATE sesiones SET ultima_actividad = ? WHERE id = ?").bind(ahora, sesionId).run();
  }

  const { expira, creada, ultima_actividad, activo, ...usuario } = fila;
  return { sesionId, usuario };
}

export async function borrarSesion(env, sesionId) {
  await env.DB.prepare("DELETE FROM sesiones WHERE id = ?").bind(sesionId).run();
}
