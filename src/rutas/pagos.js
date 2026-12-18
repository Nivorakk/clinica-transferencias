// Pagos (transferencias). Ver: admin y lectura. Alta y edición: solo admin (lo comprueba index.js).
// Datos de salud: nunca en logs ni en URLs. En la URL solo va el mes (?mes=AAAA-MM) y el id numérico.
// Importes siempre en céntimos (enteros). Nada se borra: los pagos se anulan (paso 2.3).

import { json, error, leerJson, idValido, isoAhora } from "../lib/util.js";
import { exigirConfirmacionImporte } from "../lib/importes.js";

const IMPORTE_MAXIMO_CENTIMOS = 100000000; // 1.000.000 €: tope contra errores de tecleo
const FECHA_MINIMA = "2000-01-01";

// Estados de revisión (paso 2.4). "cuadrado_banco" = comprobado en el extracto del banco.
const ESTADOS = ["pendiente", "revisado", "cuadrado_banco"];

const CAMPOS_EDITABLES = ["paciente_id", "fecha_pago", "hora_pago", "importe_centimos", "pagado_por", "concepto"];

const SELECT_PAGO = `
  SELECT p.id, p.paciente_id, pa.nombre_completo AS paciente_nombre, pa.activo AS paciente_activo,
         p.pagado_por, p.fecha_pago, p.hora_pago, p.importe_centimos, p.concepto, p.estado,
         p.imagen_ruta IS NOT NULL AS tiene_justificante, p.imagen_tipo AS justificante_tipo, p.creado, p.editado
    FROM pagos p JOIN pacientes pa ON pa.id = p.paciente_id`;

function aPago(fila) {
  return fila && { ...fila, paciente_activo: fila.paciente_activo === 1, tiene_justificante: fila.tiene_justificante === 1 };
}

// Fecha de hoy en España ('AAAA-MM-DD'): un pago no puede tener fecha futura.
function hoyEnEspana() {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Madrid" }).format(new Date());
}

function fechaValida(texto) {
  if (typeof texto !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(texto)) return false;
  const [a, m, d] = texto.split("-").map(Number);
  const fecha = new Date(Date.UTC(a, m - 1, d));
  return fecha.getUTCFullYear() === a && fecha.getUTCMonth() === m - 1 && fecha.getUTCDate() === d;
}

const textoOpcional = (valor) => (typeof valor === "string" ? valor.trim().replace(/\s+/g, " ") : "");

// Valida el formulario. Devuelve { valores } o { problema }.
function validar(datos) {
  if (!datos) return { problema: "Datos no válidos." };
  const pacienteId = Number.isSafeInteger(datos.paciente_id) && datos.paciente_id > 0 ? datos.paciente_id : null;
  const fecha = datos.fecha_pago;
  const hora = textoOpcional(datos.hora_pago);
  const importe = datos.importe_centimos;
  const pagadoPor = textoOpcional(datos.pagado_por);
  const concepto = textoOpcional(datos.concepto);

  if (!pacienteId) return { problema: "Elige el paciente." };
  if (!fechaValida(fecha)) return { problema: "La fecha del pago no es válida." };
  if (fecha < FECHA_MINIMA) return { problema: "La fecha del pago es demasiado antigua." };
  if (fecha > hoyEnEspana()) return { problema: "La fecha del pago no puede ser futura." };
  if (hora && !/^([01]\d|2[0-3]):[0-5]\d$/.test(hora)) return { problema: "La hora no es válida (formato 14:30)." };
  if (!Number.isSafeInteger(importe) || importe <= 0 || importe > IMPORTE_MAXIMO_CENTIMOS) {
    return { problema: "El importe no es válido." };
  }
  if (pagadoPor.length > 150) return { problema: "«Pagado por» admite como máximo 150 caracteres." };
  if (concepto.length > 200) return { problema: "El concepto admite como máximo 200 caracteres." };

  return {
    valores: {
      paciente_id: pacienteId,
      fecha_pago: fecha,
      hora_pago: hora || null,
      importe_centimos: importe,
      pagado_por: pagadoPor || null,
      concepto: concepto || null,
    },
  };
}

async function existePaciente(env, id) {
  return Boolean(await env.DB.prepare("SELECT 1 FROM pacientes WHERE id = ?").bind(id).first());
}

// Posible duplicado: otro pago no anulado del mismo paciente, con el mismo importe y la misma fecha.
// Si lo hay y no viene "confirmar_duplicado": true, se responde 409 para que el navegador pregunte.
async function exigirConfirmacionDuplicado(env, valores, datos, excluirId = 0) {
  if (datos?.confirmar_duplicado === true) return null;
  const { results } = await env.DB.prepare(
    `${SELECT_PAGO}
      WHERE p.anulado_en IS NULL AND p.paciente_id = ? AND p.importe_centimos = ? AND p.fecha_pago = ? AND p.id <> ?
      ORDER BY p.id LIMIT 5`
  ).bind(valores.paciente_id, valores.importe_centimos, valores.fecha_pago, excluirId).all();
  if (!results.length) return null;
  return error("Ya hay un pago igual (mismo paciente, importe y fecha).", 409, {
    codigo: "posible_duplicado",
    duplicados: results.map(aPago),
  });
}

// GET /api/pagos?mes=AAAA-MM  → pagos no anulados de ese mes (el filtro por paciente se hace en el navegador)
export async function listar(request, env) {
  const mes = new URL(request.url).searchParams.get("mes") || "";
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(mes)) return error("Mes no válido.", 400);
  const { results } = await env.DB.prepare(
    `${SELECT_PAGO}
      WHERE p.anulado_en IS NULL AND p.fecha_pago >= ? AND p.fecha_pago <= ?
      ORDER BY p.fecha_pago DESC, p.hora_pago DESC, p.id DESC`
  )
    .bind(`${mes}-01`, `${mes}-31`)
    .all();
  return json({ mes, pagos: results.map(aPago) });
}

// POST /api/pagos  { paciente_id, fecha_pago, hora_pago, importe_centimos, pagado_por, concepto, confirmar_importe_alto? }
export async function crear(request, env, ctx) {
  const datos = await leerJson(request);
  const { valores, problema } = validar(datos);
  if (problema) return error(problema, 400);
  const sinConfirmar = exigirConfirmacionImporte(valores.importe_centimos, datos);
  if (sinConfirmar) return sinConfirmar;
  if (!(await existePaciente(env, valores.paciente_id))) return error("El paciente no existe.", 400);
  const duplicado = await exigirConfirmacionDuplicado(env, valores, datos);
  if (duplicado) return duplicado;

  const resultados = await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO pagos (paciente_id, fecha_pago, hora_pago, importe_centimos, pagado_por, concepto, creado_por)
       VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id`
    ).bind(
      valores.paciente_id, valores.fecha_pago, valores.hora_pago, valores.importe_centimos,
      valores.pagado_por, valores.concepto, ctx.usuario.id
    ),
    env.DB.prepare(
      `INSERT INTO historial_cambios (usuario_id, accion, tabla, registro_id, antes_json, despues_json)
       VALUES (?, 'alta', 'pagos', last_insert_rowid(), NULL, ?)`
    ).bind(ctx.usuario.id, JSON.stringify({ ...valores, estado: "pendiente" })),
  ]);
  const id = resultados[0].results[0].id;
  const pago = await env.DB.prepare(`${SELECT_PAGO} WHERE p.id = ?`).bind(id).first();
  return json({ pago: aPago(pago) }, 201);
}

// ───────────────────────────── Papelera ─────────────────────────────
// Anular NO borra: el pago se queda en la base de datos con fecha, usuario y motivo de la anulación,
// deja de contar en listas y totales, y se puede restaurar. Solo admin (lo comprueba index.js).

const MOTIVO_MINIMO = 3;
const MOTIVO_MAXIMO = 300;

// El historial solo se escribe si el UPDATE anterior del mismo lote ha cambiado una fila
// (changes() = 1): así dos anulaciones a la vez no dejan dos entradas.
function historialSiCambia(env, ctx, accion, id, antes, despues) {
  return env.DB.prepare(
    `INSERT INTO historial_cambios (usuario_id, accion, tabla, registro_id, antes_json, despues_json)
     SELECT ?, ?, 'pagos', ?, ?, ? WHERE changes() = 1`
  ).bind(ctx.usuario.id, accion, id, JSON.stringify(antes), JSON.stringify(despues));
}

// POST /api/pagos/:id/anular  { motivo }
export async function anular(request, env, ctx) {
  const id = idValido(ctx.params.id);
  if (!id) return error("Pago no válido.", 400);
  const datos = await leerJson(request);
  const motivo = textoOpcional(datos?.motivo);
  if (motivo.length < MOTIVO_MINIMO) return error("Escribe el motivo de la anulación.", 400);
  if (motivo.length > MOTIVO_MAXIMO) return error(`El motivo admite como máximo ${MOTIVO_MAXIMO} caracteres.`, 400);

  const actual = await env.DB.prepare("SELECT id, anulado_en FROM pagos WHERE id = ?").bind(id).first();
  if (!actual) return error("El pago no existe.", 404);
  if (actual.anulado_en) return error("Este pago ya está en la papelera.", 409);

  const ahora = isoAhora();
  const despues = { anulado_en: ahora, anulado_por: ctx.usuario.id, motivo_anulacion: motivo };
  const [actualizacion] = await env.DB.batch([
    env.DB.prepare(
      "UPDATE pagos SET anulado_en = ?, anulado_por = ?, motivo_anulacion = ? WHERE id = ? AND anulado_en IS NULL"
    ).bind(ahora, ctx.usuario.id, motivo, id),
    historialSiCambia(env, ctx, "anulacion", id, { anulado_en: null, anulado_por: null, motivo_anulacion: null }, despues),
  ]);
  if (actualizacion.meta.changes !== 1) return error("Este pago ya está en la papelera.", 409);
  return json({ ok: true });
}

// POST /api/pagos/:id/restaurar  { confirmar_duplicado? }
export async function restaurar(request, env, ctx) {
  const id = idValido(ctx.params.id);
  if (!id) return error("Pago no válido.", 400);
  const datos = (await leerJson(request)) || {};

  const actual = await env.DB.prepare(
    "SELECT id, paciente_id, importe_centimos, fecha_pago, anulado_en, anulado_por, motivo_anulacion FROM pagos WHERE id = ?"
  ).bind(id).first();
  if (!actual) return error("El pago no existe.", 404);
  if (!actual.anulado_en) return error("Este pago no está en la papelera.", 409);

  // Al volver, ¿choca con otro pago activo igual (mismo paciente, importe y fecha)?
  const duplicado = await exigirConfirmacionDuplicado(env, actual, datos, id);
  if (duplicado) return duplicado;

  const antes = { anulado_en: actual.anulado_en, anulado_por: actual.anulado_por, motivo_anulacion: actual.motivo_anulacion };
  const [actualizacion] = await env.DB.batch([
    env.DB.prepare(
      "UPDATE pagos SET anulado_en = NULL, anulado_por = NULL, motivo_anulacion = NULL WHERE id = ? AND anulado_en IS NOT NULL"
    ).bind(id),
    historialSiCambia(env, ctx, "restauracion", id, antes, { anulado_en: null, anulado_por: null, motivo_anulacion: null }),
  ]);
  if (actualizacion.meta.changes !== 1) return error("Este pago no está en la papelera.", 409);
  const pago = await env.DB.prepare(`${SELECT_PAGO} WHERE p.id = ?`).bind(id).first();
  return json({ pago: aPago(pago) });
}

// GET /api/papelera  → pagos anulados, los más recientes primero.
export async function listarPapelera(request, env) {
  const { results } = await env.DB.prepare(
    `SELECT p.id, p.paciente_id, pa.nombre_completo AS paciente_nombre, p.pagado_por, p.fecha_pago, p.hora_pago,
            p.importe_centimos, p.concepto, p.imagen_ruta IS NOT NULL AS tiene_justificante,
            p.imagen_tipo AS justificante_tipo, p.anulado_en, p.motivo_anulacion,
            u.nombre AS anulado_por_nombre
       FROM pagos p
       JOIN pacientes pa ON pa.id = p.paciente_id
       LEFT JOIN usuarios u ON u.id = p.anulado_por
      WHERE p.anulado_en IS NOT NULL
      ORDER BY p.anulado_en DESC, p.id DESC
      LIMIT 1000`
  ).all();
  return json({ pagos: results.map((r) => ({ ...r, tiene_justificante: r.tiene_justificante === 1 })) });
}

// PUT /api/pagos/:id  (mismos campos que el alta)
// Cambiar de paciente se registra como "movimiento"; el resto de cambios, como "edicion".
export async function editar(request, env, ctx) {
  const id = idValido(ctx.params.id);
  if (!id) return error("Pago no válido.", 400);
  const datos = await leerJson(request);
  const { valores, problema } = validar(datos);
  if (problema) return error(problema, 400);

  const actual = await env.DB.prepare(
    `SELECT id, ${CAMPOS_EDITABLES.join(", ")}, estado, anulado_en FROM pagos WHERE id = ?`
  ).bind(id).first();
  if (!actual) return error("El pago no existe.", 404);
  if (actual.anulado_en) return error("Este pago está anulado (en la papelera). Restáuralo antes de editarlo.", 409);

  const sinConfirmar = exigirConfirmacionImporte(valores.importe_centimos, datos, actual.importe_centimos);
  if (sinConfirmar) return sinConfirmar;
  if (valores.paciente_id !== actual.paciente_id && !(await existePaciente(env, valores.paciente_id))) {
    return error("El paciente no existe.", 400);
  }
  // Solo se comprueba si cambia alguno de los tres datos que definen un duplicado.
  const cambiaClave = ["paciente_id", "importe_centimos", "fecha_pago"].some((c) => valores[c] !== actual[c]);
  if (cambiaClave) {
    const duplicado = await exigirConfirmacionDuplicado(env, valores, datos, id);
    if (duplicado) return duplicado;
  }

  const antes = {};
  const despues = {};
  for (const campo of CAMPOS_EDITABLES) {
    if (campo !== "paciente_id" && actual[campo] !== valores[campo]) {
      antes[campo] = actual[campo];
      despues[campo] = valores[campo];
    }
  }
  const seMueve = valores.paciente_id !== actual.paciente_id;
  // Si cambia el paciente, el importe o la fecha, la revisión anterior ya no vale: vuelve a "pendiente".
  const reiniciaEstado = cambiaClave && actual.estado !== "pendiente";
  if (reiniciaEstado) {
    antes.estado = actual.estado;
    despues.estado = "pendiente";
  }
  if (!seMueve && !Object.keys(despues).length) {
    const pago = await env.DB.prepare(`${SELECT_PAGO} WHERE p.id = ?`).bind(id).first();
    return json({ pago: aPago(pago), sin_cambios: true });
  }

  const registrar = (accion, a, d) =>
    env.DB.prepare(
      `INSERT INTO historial_cambios (usuario_id, accion, tabla, registro_id, antes_json, despues_json)
       VALUES (?, ?, 'pagos', ?, ?, ?)`
    ).bind(ctx.usuario.id, accion, id, JSON.stringify(a), JSON.stringify(d));

  const operaciones = [
    env.DB.prepare(
      `UPDATE pagos SET paciente_id = ?, fecha_pago = ?, hora_pago = ?, importe_centimos = ?,
                        pagado_por = ?, concepto = ?, estado = ?, editado = ?
        WHERE id = ? AND anulado_en IS NULL`
    ).bind(
      valores.paciente_id, valores.fecha_pago, valores.hora_pago, valores.importe_centimos,
      valores.pagado_por, valores.concepto, reiniciaEstado ? "pendiente" : actual.estado, isoAhora(), id
    ),
  ];
  if (seMueve) operaciones.push(registrar("movimiento", { paciente_id: actual.paciente_id }, { paciente_id: valores.paciente_id }));
  if (Object.keys(despues).length) operaciones.push(registrar("edicion", antes, despues));
  await env.DB.batch(operaciones);

  const pago = await env.DB.prepare(`${SELECT_PAGO} WHERE p.id = ?`).bind(id).first();
  return json({ pago: aPago(pago), ...(reiniciaEstado ? { estado_reiniciado: true } : {}) });
}

// ───────────────────────────── Estados e historial (2.4) ─────────────────────────────

// POST /api/pagos/:id/estado  { estado: "pendiente" | "revisado" | "cuadrado_banco" }  (solo admin)
// Se registra en el historial como "edicion" con el estado anterior y el nuevo.
export async function cambiarEstado(request, env, ctx) {
  const id = idValido(ctx.params.id);
  if (!id) return error("Pago no válido.", 400);
  const datos = await leerJson(request);
  const estado = datos?.estado;
  if (!ESTADOS.includes(estado)) return error("Estado no válido.", 400);

  const actual = await env.DB.prepare("SELECT estado, anulado_en FROM pagos WHERE id = ?").bind(id).first();
  if (!actual) return error("El pago no existe.", 404);
  if (actual.anulado_en) return error("Este pago está anulado (en la papelera). Restáuralo antes de cambiar su estado.", 409);
  if (actual.estado === estado) return json({ estado, sin_cambios: true });

  // "AND estado = ?" evita pisar un cambio que otra persona haya hecho a la vez.
  const [actualizacion] = await env.DB.batch([
    env.DB.prepare("UPDATE pagos SET estado = ?, editado = ? WHERE id = ? AND estado = ? AND anulado_en IS NULL")
      .bind(estado, isoAhora(), id, actual.estado),
    historialSiCambia(env, ctx, "edicion", id, { estado: actual.estado }, { estado }),
  ]);
  if (actualizacion.meta.changes !== 1) return error("Otra persona acaba de cambiar este pago. Recarga la página.", 409);
  return json({ estado });
}

// GET /api/pagos/:id/historial  → todos los cambios del pago, del más antiguo al más reciente.
// Nunca devuelve las claves de R2 ni las huellas: solo si había justificante y de qué tipo.
export async function historial(request, env, ctx) {
  const id = idValido(ctx.params.id);
  if (!id) return error("Pago no válido.", 400);
  const pago = await env.DB.prepare("SELECT anulado_en FROM pagos WHERE id = ?").bind(id).first();
  // La papelera es solo de admin: el rol lectura no ve los pagos anulados.
  if (!pago || (pago.anulado_en && ctx.usuario.rol !== "admin")) return error("El pago no existe.", 404);

  const { results } = await env.DB.prepare(
    `SELECT h.id, h.accion, h.fecha, h.antes_json, h.despues_json, u.nombre AS usuario_nombre
       FROM historial_cambios h LEFT JOIN usuarios u ON u.id = h.usuario_id
      WHERE h.tabla = 'pagos' AND h.registro_id = ?
      ORDER BY h.id`
  ).bind(id).all();

  const limpiar = (texto) => {
    const o = JSON.parse(texto || "null");
    if (!o) return null;
    const { imagen_ruta, imagen_hash, archivo_anterior, ...resto } = o;
    if ("imagen_ruta" in o) resto.justificante = Boolean(imagen_ruta);
    if ("archivo_anterior" in o) resto.version_anterior = Boolean(archivo_anterior);
    return resto;
  };
  const entradas = results.map((h) => ({
    id: h.id,
    accion: h.accion,
    fecha: h.fecha,
    usuario_nombre: h.usuario_nombre,
    antes: limpiar(h.antes_json),
    despues: limpiar(h.despues_json),
  }));

  // Nombres de los pacientes (movimientos) y usuarios (anulaciones) que aparecen.
  const ids = (campo) =>
    [...new Set(entradas.flatMap((e) => [e.antes?.[campo], e.despues?.[campo]]).filter(Number.isSafeInteger))];
  const nombres = async (consulta, lista) => {
    if (!lista.length) return {};
    const { results: filas } = await env.DB.prepare(`${consulta} (${lista.map(() => "?").join(",")})`).bind(...lista).all();
    return Object.fromEntries(filas.map((f) => [f.id, f.nombre]));
  };
  return json({
    entradas,
    pacientes: await nombres("SELECT id, nombre_completo AS nombre FROM pacientes WHERE id IN", ids("paciente_id")),
    usuarios: await nombres("SELECT id, nombre FROM usuarios WHERE id IN", ids("anulado_por")),
  });
}
