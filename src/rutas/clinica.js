// Fase 4, paso 4.2: datos de la clínica para los documentos (docs/plan-fase4.md).
// Ver: admin y lectura (los necesita el «Resumen de pagos»). Cambiar: solo admin (lo comprueba index.js).
// Una sola fila (id = 1). Nada se borra: se edita, y cada cambio va al historial en la misma operación.
import { json, error, leerJson, isoAhora } from "../lib/util.js";

// Campo → [obligatorio, largo máximo, comprobación extra, mensaje si no la pasa]
const CAMPOS = {
  nombre: [true, 120],
  nif: [false, 20, /^[A-Za-z0-9-]+$/, "El NIF solo puede llevar letras, números y guiones (sin espacios)."],
  direccion: [false, 200],
  telefono: [false, 30, /^[0-9+()\s.-]+$/, "El teléfono solo puede llevar números, espacios y los signos + ( ) - ."],
  correo: [false, 120, /^[^\s@]+@[^\s@]+\.[^\s@]+$/, "El correo no parece válido."],
  registro_sanitario: [false, 60],
};
const NOMBRES = {
  nombre: "El nombre",
  nif: "El NIF",
  direccion: "La dirección",
  telefono: "El teléfono",
  correo: "El correo",
  registro_sanitario: "El número de registro sanitario",
};
const COLUMNAS = Object.keys(CAMPOS);

function validar(datos) {
  const valores = {};
  for (const [campo, [obligatorio, maximo, patron, mensaje]] of Object.entries(CAMPOS)) {
    const bruto = datos[campo] ?? "";
    if (typeof bruto !== "string") return { problema: `${NOMBRES[campo]} no es válido.` };
    // Espacios de más fuera; en la dirección se respetan los saltos de línea (máximo 3 líneas).
    const texto =
      campo === "direccion"
        ? bruto.split(/\r?\n/).map((l) => l.trim().replace(/\s+/g, " ")).filter(Boolean).join("\n")
        : bruto.trim().replace(/\s+/g, " ");
    if (obligatorio && !texto) return { problema: `${NOMBRES[campo]} es obligatorio.` };
    if (texto.length > maximo) return { problema: `${NOMBRES[campo]} es demasiado largo (máximo ${maximo} caracteres).` };
    if (campo === "direccion" && texto.split("\n").length > 3) return { problema: "La dirección puede tener como mucho 3 líneas." };
    if (texto && patron && !patron.test(texto)) return { problema: mensaje };
    valores[campo] = campo === "nif" ? texto.toUpperCase() : texto;
  }
  return { valores };
}

const SELECT = `SELECT ${COLUMNAS.join(", ")}, actualizado_en FROM clinica WHERE id = 1`;

// GET /api/clinica → { clinica: {…} } o { clinica: null } si aún no se han escrito.
export async function ver(request, env) {
  return json({ clinica: await env.DB.prepare(SELECT).first() });
}

// PUT /api/clinica  { nombre, nif, direccion, telefono, correo, registro_sanitario }
export async function guardar(request, env, ctx) {
  const datos = await leerJson(request);
  if (!datos) return error("Datos no válidos.", 400);
  const { valores, problema } = validar(datos);
  if (problema) return error(problema, 400);
  const actual = await env.DB.prepare(SELECT).first();

  if (!actual) {
    try {
      await env.DB.batch([
        env.DB.prepare(
          `INSERT INTO clinica (id, ${COLUMNAS.join(", ")}, actualizado_por) VALUES (1, ${COLUMNAS.map(() => "?").join(", ")}, ?)`
        ).bind(...COLUMNAS.map((c) => valores[c]), ctx.usuario.id),
        env.DB.prepare(
          `INSERT INTO historial_cambios (usuario_id, accion, tabla, registro_id, antes_json, despues_json)
           VALUES (?, 'alta', 'clinica', 1, NULL, ?)`
        ).bind(ctx.usuario.id, JSON.stringify(valores)),
      ]);
    } catch {
      return error("Otra persona acaba de guardar los datos de la clínica. Recarga la página.", 409);
    }
    return json({ clinica: await env.DB.prepare(SELECT).first() }, 201);
  }

  const antes = {};
  const despues = {};
  for (const c of COLUMNAS) {
    if (actual[c] !== valores[c]) {
      antes[c] = actual[c];
      despues[c] = valores[c];
    }
  }
  if (!Object.keys(despues).length) return json({ clinica: actual, sin_cambios: true });

  // Solo se guarda si nadie lo ha cambiado desde que se leyó (mismos valores que al leerlo).
  const [actualizacion] = await env.DB.batch([
    env.DB.prepare(
      `UPDATE clinica SET ${COLUMNAS.map((c) => `${c} = ?`).join(", ")}, actualizado_en = ?, actualizado_por = ?
        WHERE id = 1 AND ${COLUMNAS.map((c) => `${c} = ?`).join(" AND ")}`
    ).bind(...COLUMNAS.map((c) => valores[c]), isoAhora(), ctx.usuario.id, ...COLUMNAS.map((c) => actual[c])),
    env.DB.prepare(
      `INSERT INTO historial_cambios (usuario_id, accion, tabla, registro_id, antes_json, despues_json)
       SELECT ?, 'edicion', 'clinica', 1, ?, ? WHERE changes() = 1`
    ).bind(ctx.usuario.id, JSON.stringify(antes), JSON.stringify(despues)),
  ]);
  if (actualizacion.meta.changes !== 1) return error("Otra persona acaba de cambiar los datos de la clínica. Recarga la página.", 409);
  return json({ clinica: await env.DB.prepare(SELECT).first() });
}

// GET /api/clinica/historial (solo admin) → cambios de los datos de la clínica, el más reciente primero.
export async function historial(request, env) {
  const { results } = await env.DB.prepare(
    `SELECT h.id, h.accion, h.fecha, h.antes_json, h.despues_json, u.nombre AS usuario_nombre
       FROM historial_cambios h LEFT JOIN usuarios u ON u.id = h.usuario_id
      WHERE h.tabla = 'clinica' ORDER BY h.id DESC`
  ).all();
  return json({
    entradas: results.map((h) => ({
      id: h.id,
      accion: h.accion,
      fecha: h.fecha,
      usuario_nombre: h.usuario_nombre,
      antes: JSON.parse(h.antes_json || "null"),
      despues: JSON.parse(h.despues_json || "null"),
    })),
  });
}
