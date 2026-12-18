// Pacientes. Ver: roles admin y lectura. Alta y edición: solo admin (lo comprueba index.js).
// Son datos de salud: nunca en logs ni en URLs (solo el id numérico, que no identifica a nadie).
// Nada se borra: un paciente que deja de venir se marca como inactivo.

import { json, error, leerJson, idValido } from "../lib/util.js";
import { exigirConfirmacionImporte, UMBRAL_TARIFA_CENTIMOS } from "../lib/importes.js";

const TARIFA_MAXIMA_CENTIMOS = 100000000; // 1.000.000 €: tope de seguridad contra errores de tecleo

const CAMPOS = "id, nombre_completo, pagadores_habituales, tarifa_sesion_centimos, activo, creado";

function aPaciente(fila) {
  return fila && { ...fila, activo: fila.activo === 1 };
}

// Valida los datos del formulario. Devuelve { valores } o { problema }.
function validar(datos, { conActivo }) {
  if (!datos) return { problema: "Datos no válidos." };
  const nombre = typeof datos.nombre_completo === "string" ? datos.nombre_completo.trim().replace(/\s+/g, " ") : "";
  const pagadores = typeof datos.pagadores_habituales === "string" ? datos.pagadores_habituales.trim() : "";
  const tarifa = datos.tarifa_sesion_centimos;

  if (!nombre || nombre.length > 150) return { problema: "Escribe el nombre completo (máximo 150 caracteres)." };
  if (pagadores.length > 300) return { problema: "«Quién suele pagar» admite como máximo 300 caracteres." };
  if (!Number.isSafeInteger(tarifa) || tarifa < 0 || tarifa > TARIFA_MAXIMA_CENTIMOS) {
    return { problema: "La tarifa por sesión no es válida." };
  }
  const valores = { nombre_completo: nombre, pagadores_habituales: pagadores || null, tarifa_sesion_centimos: tarifa };
  if (conActivo) {
    if (typeof datos.activo !== "boolean") return { problema: "Indica si el paciente está activo." };
    valores.activo = datos.activo ? 1 : 0;
  }
  return { valores };
}

// "José  Pérez" y "jose perez" cuentan como el mismo nombre (sin mayúsculas, tildes ni espacios de más).
const claveNombre = (t) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

// Si ya hay otro paciente con el mismo nombre, responde 409 (nombre_repetido) para que la administración
// confirme que es otra persona. Con "confirmar_nombre_repetido": true se guarda igualmente.
// Se compara en el Worker (no en SQL) porque SQLite no ignora las tildes.
async function avisoNombreRepetido(env, nombre, datos, idPropio = null) {
  if (datos.confirmar_nombre_repetido === true) return null;
  const { results } = await env.DB.prepare(`SELECT ${CAMPOS} FROM pacientes`).all();
  const clave = claveNombre(nombre);
  const iguales = results.filter((p) => p.id !== idPropio && claveNombre(p.nombre_completo) === clave);
  if (!iguales.length) return null;
  return json(
    {
      error: "Ya existe un paciente con este nombre. ¿Es otra persona?",
      codigo: "nombre_repetido",
      pacientes: iguales.map(aPaciente),
    },
    409
  );
}

// GET /api/pacientes
export async function listar(request, env) {
  const { results } = await env.DB.prepare(
    `SELECT ${CAMPOS} FROM pacientes ORDER BY activo DESC, nombre_completo COLLATE NOCASE`
  ).all();
  return json({ pacientes: results.map(aPaciente) });
}

// POST /api/pacientes  { nombre_completo, pagadores_habituales, tarifa_sesion_centimos }
export async function crear(request, env, ctx) {
  const datos = await leerJson(request);
  const { valores, problema } = validar(datos, { conActivo: false });
  if (problema) return error(problema, 400);
  const sinConfirmar = exigirConfirmacionImporte(valores.tarifa_sesion_centimos, datos, null, UMBRAL_TARIFA_CENTIMOS);
  if (sinConfirmar) return sinConfirmar;
  const repetido = await avisoNombreRepetido(env, valores.nombre_completo, datos);
  if (repetido) return repetido;

  // INSERT ... RETURNING devuelve el id nuevo; el historial va en la misma transacción
  // usando last_insert_rowid() para apuntar al registro recién creado.
  const resultados = await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO pacientes (nombre_completo, pagadores_habituales, tarifa_sesion_centimos)
       VALUES (?, ?, ?) RETURNING ${CAMPOS}`
    ).bind(valores.nombre_completo, valores.pagadores_habituales, valores.tarifa_sesion_centimos),
    env.DB.prepare(
      `INSERT INTO historial_cambios (usuario_id, accion, tabla, registro_id, antes_json, despues_json)
       VALUES (?, 'alta', 'pacientes', last_insert_rowid(), NULL, ?)`
    ).bind(ctx.usuario.id, JSON.stringify({ ...valores, activo: 1 })),
  ]);
  return json({ paciente: aPaciente(resultados[0].results[0]) }, 201);
}

// PUT /api/pacientes/:id  { nombre_completo, pagadores_habituales, tarifa_sesion_centimos, activo }
export async function editar(request, env, ctx) {
  const id = idValido(ctx.params.id);
  if (!id) return error("Paciente no válido.", 400);
  const datos = await leerJson(request);
  const { valores, problema } = validar(datos, { conActivo: true });
  if (problema) return error(problema, 400);

  const actual = await env.DB.prepare(`SELECT ${CAMPOS} FROM pacientes WHERE id = ?`).bind(id).first();
  if (!actual) return error("El paciente no existe.", 404);
  const sinConfirmar = exigirConfirmacionImporte(valores.tarifa_sesion_centimos, datos, actual.tarifa_sesion_centimos, UMBRAL_TARIFA_CENTIMOS);
  if (sinConfirmar) return sinConfirmar;
  // Solo se pregunta si el nombre cambia (al editar otra cosa no se vuelve a avisar).
  if (claveNombre(actual.nombre_completo) !== claveNombre(valores.nombre_completo)) {
    const repetido = await avisoNombreRepetido(env, valores.nombre_completo, datos, id);
    if (repetido) return repetido;
  }

  // En el historial solo se guardan los campos que cambian, con su valor anterior y el nuevo.
  const antes = {};
  const despues = {};
  for (const campo of Object.keys(valores)) {
    if (actual[campo] !== valores[campo]) {
      antes[campo] = actual[campo];
      despues[campo] = valores[campo];
    }
  }
  if (!Object.keys(despues).length) return json({ paciente: aPaciente(actual), sin_cambios: true });

  const resultados = await env.DB.batch([
    env.DB.prepare(
      `UPDATE pacientes SET nombre_completo = ?, pagadores_habituales = ?, tarifa_sesion_centimos = ?, activo = ?
        WHERE id = ? RETURNING ${CAMPOS}`
    ).bind(valores.nombre_completo, valores.pagadores_habituales, valores.tarifa_sesion_centimos, valores.activo, id),
    env.DB.prepare(
      `INSERT INTO historial_cambios (usuario_id, accion, tabla, registro_id, antes_json, despues_json)
       VALUES (?, 'edicion', 'pacientes', ?, ?, ?)`
    ).bind(ctx.usuario.id, id, JSON.stringify(antes), JSON.stringify(despues)),
  ]);
  return json({ paciente: aPaciente(resultados[0].results[0]) });
}
