// Gestión de cuentas de usuario. Todas estas rutas son SOLO para admin (lo comprueba index.js).
// Nunca se devuelven hashes ni sales, y la contraseña temporal solo viaja una vez, en la respuesta del alta.

import { crearHash, contrasenaTemporal } from "../lib/contrasenas.js";
import { json, error, isoAhora, leerJson, idValido } from "../lib/util.js";

const ROLES = ["admin", "lectura"];
const PATRON_USUARIO = /^[A-Za-z0-9._-]{3,40}$/;
const PATRON_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// GET /api/usuarios
export async function listar(request, env) {
  const { results } = await env.DB.prepare(
    `SELECT id, usuario, nombre, email, rol, activo, debe_cambiar,
            (bloqueado_hasta IS NOT NULL AND bloqueado_hasta > ?) AS bloqueado, creado
       FROM usuarios
      ORDER BY activo DESC, nombre COLLATE NOCASE`
  )
    .bind(isoAhora())
    .all();
  return json({
    usuarios: results.map((u) => ({
      ...u,
      activo: u.activo === 1,
      debe_cambiar: u.debe_cambiar === 1,
      bloqueado: u.bloqueado === 1,
    })),
  });
}

// POST /api/usuarios  { nombre, usuario, rol, email? }
export async function crear(request, env, ctx) {
  const datos = await leerJson(request);
  if (!datos) return error("Datos no válidos.", 400);

  const nombre = typeof datos.nombre === "string" ? datos.nombre.trim() : "";
  const usuario = typeof datos.usuario === "string" ? datos.usuario.trim() : "";
  const rol = datos.rol;
  const email = typeof datos.email === "string" && datos.email.trim() ? datos.email.trim() : null;

  if (!nombre || nombre.length > 100) return error("Escribe el nombre (máximo 100 caracteres).", 400);
  if (!PATRON_USUARIO.test(usuario)) {
    return error("El usuario debe tener entre 3 y 40 caracteres: letras sin tilde, números, punto, guion o guion bajo.", 400);
  }
  if (!ROLES.includes(rol)) return error("Elige un rol válido.", 400);
  if (email && (email.length > 200 || !PATRON_EMAIL.test(email))) return error("El email no es válido.", 400);

  const existe = await env.DB.prepare("SELECT 1 FROM usuarios WHERE usuario = ?").bind(usuario).first();
  if (existe) return error("Ya existe una cuenta con ese usuario.", 409);

  const temporal = contrasenaTemporal();
  const { hash, sal, iteraciones } = await crearHash(temporal);
  const despues = { usuario, nombre, email, rol, debe_cambiar: 1, activo: 1 };

  // Alta y registro en el historial en la misma transacción (sin hash, sal ni contraseña).
  try {
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO usuarios (usuario, nombre, email, rol, hash_contrasena, sal, iteraciones, debe_cambiar)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1)`
      ).bind(usuario, nombre, email, rol, hash, sal, iteraciones),
      env.DB.prepare(
        `INSERT INTO historial_cambios (usuario_id, accion, tabla, registro_id, antes_json, despues_json)
         SELECT ?, 'alta', 'usuarios', id, NULL, ? FROM usuarios WHERE usuario = ?`
      ).bind(ctx.usuario.id, JSON.stringify(despues), usuario),
    ]);
  } catch (e) {
    // Dos altas simultáneas con el mismo usuario.
    if (String(e?.message).includes("UNIQUE")) return error("Ya existe una cuenta con ese usuario.", 409);
    throw e;
  }

  const creado = await env.DB.prepare("SELECT id, usuario, nombre, email, rol, creado FROM usuarios WHERE usuario = ?")
    .bind(usuario)
    .first();
  return json({ usuario: creado, contrasena_temporal: temporal }, 201);
}

// Busca la cuenta de la ruta (/api/usuarios/:id/...) y comprueba que no sea la propia.
// Devuelve { cuenta } o { respuesta } con el error que hay que enviar.
async function cuentaAjena(env, ctx, textoAccion) {
  const id = idValido(ctx.params.id);
  if (!id) return { respuesta: error("Cuenta no válida.", 400) };
  if (id === ctx.usuario.id) return { respuesta: error(`No puedes ${textoAccion} tu propia cuenta.`, 400) };
  const cuenta = await env.DB.prepare("SELECT id, usuario, nombre, activo, debe_cambiar FROM usuarios WHERE id = ?")
    .bind(id)
    .first();
  if (!cuenta) return { respuesta: error("La cuenta no existe.", 404) };
  return { cuenta };
}

// POST /api/usuarios/:id/desactivar  y  /api/usuarios/:id/activar
function cambiarActivo(nuevoValor) {
  return async (request, env, ctx) => {
    const { cuenta, respuesta } = await cuentaAjena(env, ctx, nuevoValor ? "reactivar" : "desactivar");
    if (respuesta) return respuesta;
    if (cuenta.activo === nuevoValor) return json({ ok: true }); // ya estaba así: nada que registrar

    const operaciones = [
      env.DB.prepare("UPDATE usuarios SET activo = ? WHERE id = ?").bind(nuevoValor, cuenta.id),
      env.DB.prepare(
        `INSERT INTO historial_cambios (usuario_id, accion, tabla, registro_id, antes_json, despues_json)
         VALUES (?, 'edicion', 'usuarios', ?, ?, ?)`
      ).bind(ctx.usuario.id, cuenta.id, JSON.stringify({ activo: cuenta.activo }), JSON.stringify({ activo: nuevoValor })),
    ];
    // Al desactivar, se le echa de todas las sesiones abiertas al momento.
    if (!nuevoValor) operaciones.push(env.DB.prepare("DELETE FROM sesiones WHERE usuario_id = ?").bind(cuenta.id));
    await env.DB.batch(operaciones);
    return json({ ok: true });
  };
}
export const desactivar = cambiarActivo(0);
export const activar = cambiarActivo(1);

// POST /api/usuarios/:id/restablecer → nueva contraseña temporal (se muestra una sola vez)
export async function restablecer(request, env, ctx) {
  const { cuenta, respuesta } = await cuentaAjena(env, ctx, "restablecer la contraseña de");
  if (respuesta) return respuesta;

  const temporal = contrasenaTemporal();
  const { hash, sal, iteraciones } = await crearHash(temporal);
  await env.DB.batch([
    env.DB.prepare(
      `UPDATE usuarios SET hash_contrasena = ?, sal = ?, iteraciones = ?, debe_cambiar = 1,
              intentos_fallidos = 0, bloqueado_hasta = NULL
        WHERE id = ?`
    ).bind(hash, sal, iteraciones, cuenta.id),
    env.DB.prepare(
      `INSERT INTO historial_cambios (usuario_id, accion, tabla, registro_id, antes_json, despues_json)
       VALUES (?, 'cambio_contrasena', 'usuarios', ?, ?, ?)`
    ).bind(
      ctx.usuario.id,
      cuenta.id,
      JSON.stringify({ debe_cambiar: cuenta.debe_cambiar }),
      JSON.stringify({ debe_cambiar: 1, restablecida_por_admin: true })
    ),
    env.DB.prepare("DELETE FROM sesiones WHERE usuario_id = ?").bind(cuenta.id),
  ]);
  return json({ usuario: { id: cuenta.id, usuario: cuenta.usuario, nombre: cuenta.nombre }, contrasena_temporal: temporal });
}
