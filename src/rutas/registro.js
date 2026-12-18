// Fase 3: registro por paciente. Sesiones esperadas de cada mes frente a lo pagado (docs/plan-fase3.md).
// Ver: admin y lectura. Apuntar o corregir sesiones: solo admin (lo comprueba index.js).
// Importes en céntimos. Nada se borra: para "quitar" las sesiones de un mes se ponen a 0.
//
// Cómo se cuenta lo pagado: cada pago (no anulado) cuenta en el mes de su FECHA DE PAGO.
// Como a veces se paga un mes más tarde, además de la diferencia de cada mes se calcula un
// SALDO ACUMULADO (todo lo pagado menos todo lo esperado hasta ese mes): si es negativo, el
// paciente debe dinero; si es positivo, tiene pagado de más (a cuenta).

import { json, error, leerJson, idValido } from "../lib/util.js";

const SESIONES_MAXIMAS = 31; // por mes
const MES_MINIMO = "2000-01";
const MESES_FUTUROS = 12; // se pueden apuntar sesiones previstas hasta un año por delante

const mesValido = (texto) => typeof texto === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(texto);

// Mes actual en España ('AAAA-MM') y suma de meses.
export function mesActual() {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Madrid" }).format(new Date()).slice(0, 7);
}
export function sumarMeses(mes, n) {
  const [a, m] = mes.split("-").map(Number);
  const fecha = new Date(Date.UTC(a, m - 1 + n, 1));
  return `${fecha.getUTCFullYear()}-${String(fecha.getUTCMonth() + 1).padStart(2, "0")}`;
}

const CAMPOS_PACIENTE = "id, nombre_completo, pagadores_habituales, tarifa_sesion_centimos, activo";

// Porcentaje pagado (entero, redondeado hacia abajo: 99,6 % no debe parecer 100 %).
// null si no se esperaba nada ese mes (no hay porcentaje que calcular).
export function porcentaje(pagado, esperado) {
  return esperado > 0 ? Math.floor((pagado * 100) / esperado) : null;
}

// Registro completo de un paciente: un elemento por cada mes que tiene sesiones apuntadas o pagos,
// más el mes actual. Del más antiguo al más reciente, con el saldo acumulado.
export async function calcularRegistro(env, pacienteId, hastaMes = mesActual()) {
  const [esperadas, pagos] = await env.DB.batch([
    env.DB.prepare(
      "SELECT id, mes, n_sesiones, importe_esperado_centimos FROM sesiones_esperadas WHERE paciente_id = ?"
    ).bind(pacienteId),
    env.DB.prepare(
      `SELECT substr(fecha_pago, 1, 7) AS mes, SUM(importe_centimos) AS pagado, COUNT(*) AS n
         FROM pagos WHERE paciente_id = ? AND anulado_en IS NULL GROUP BY mes`
    ).bind(pacienteId),
  ]);
  const porMes = new Map();
  const fila = (mes) => {
    if (!porMes.has(mes)) {
      porMes.set(mes, { mes, registrado: false, sesiones_id: null, n_sesiones: 0, importe_esperado_centimos: 0, pagado_centimos: 0, n_pagos: 0 });
    }
    return porMes.get(mes);
  };
  for (const e of esperadas.results) {
    Object.assign(fila(e.mes), { registrado: true, sesiones_id: e.id, n_sesiones: e.n_sesiones, importe_esperado_centimos: e.importe_esperado_centimos });
  }
  for (const p of pagos.results) Object.assign(fila(p.mes), { pagado_centimos: p.pagado, n_pagos: p.n });
  fila(hastaMes);

  let saldo = 0;
  const meses = [...porMes.values()]
    .sort((a, b) => a.mes.localeCompare(b.mes))
    .map((m) => {
      saldo += m.pagado_centimos - m.importe_esperado_centimos;
      return {
        ...m,
        diferencia_centimos: m.pagado_centimos - m.importe_esperado_centimos,
        porcentaje_pagado: porcentaje(m.pagado_centimos, m.importe_esperado_centimos),
        saldo_centimos: saldo,
      };
    });
  // El saldo "a día de hoy" no cuenta los meses futuros (sesiones previstas que aún no tocan).
  const hastaHoy = meses.filter((m) => m.mes <= hastaMes);
  return { meses, saldo_actual_centimos: hastaHoy.length ? hastaHoy.at(-1).saldo_centimos : 0 };
}

// GET /api/pacientes/:id/registro
export async function ver(request, env, ctx) {
  const id = idValido(ctx.params.id);
  if (!id) return error("Paciente no válido.", 400);
  const paciente = await env.DB.prepare(`SELECT ${CAMPOS_PACIENTE} FROM pacientes WHERE id = ?`).bind(id).first();
  if (!paciente) return error("El paciente no existe.", 404);
  const registro = await calcularRegistro(env, id);
  return json({ paciente: { ...paciente, activo: paciente.activo === 1 }, mes_actual: mesActual(), ...registro });
}

// POST /api/pacientes/:id/sesiones  { mes, n_sesiones }
// Apunta (o corrige) las sesiones esperadas de un mes. El importe esperado lo calcula el Worker
// (sesiones × tarifa actual del paciente) y se GUARDA: si la tarifa cambia después, los meses ya
// apuntados conservan su importe (decisión de la clínica). Historial: "alta" la primera vez y "edicion"
// después, con el valor anterior y el nuevo (y la tarifa usada).
export async function guardarSesiones(request, env, ctx) {
  const id = idValido(ctx.params.id);
  if (!id) return error("Paciente no válido.", 400);
  const datos = await leerJson(request);
  if (!datos) return error("Datos no válidos.", 400);
  const { mes, n_sesiones: n } = datos;

  if (!mesValido(mes) || mes < MES_MINIMO) return error("El mes no es válido.", 400);
  if (mes > sumarMeses(mesActual(), MESES_FUTUROS)) return error("Solo se pueden apuntar sesiones hasta un año por delante.", 400);
  if (!Number.isSafeInteger(n) || n < 0 || n > SESIONES_MAXIMAS) return error(`El número de sesiones debe estar entre 0 y ${SESIONES_MAXIMAS}.`, 400);

  const paciente = await env.DB.prepare("SELECT tarifa_sesion_centimos FROM pacientes WHERE id = ?").bind(id).first();
  if (!paciente) return error("El paciente no existe.", 404);
  const actual = await env.DB.prepare(
    "SELECT id, n_sesiones, importe_esperado_centimos FROM sesiones_esperadas WHERE paciente_id = ? AND mes = ?"
  ).bind(id, mes).first();

  // Mismas sesiones: no se toca nada (tampoco se recalcula con una tarifa nueva).
  if (actual && actual.n_sesiones === n) {
    return json({ sesiones: { mes, n_sesiones: n, importe_esperado_centimos: actual.importe_esperado_centimos }, sin_cambios: true });
  }
  const tarifa = paciente.tarifa_sesion_centimos;
  const importe = n * tarifa; // céntimos enteros × entero: sin decimales
  const nuevo = { n_sesiones: n, importe_esperado_centimos: importe };

  if (!actual) {
    try {
      await env.DB.batch([
        env.DB.prepare(
          "INSERT INTO sesiones_esperadas (paciente_id, mes, n_sesiones, importe_esperado_centimos) VALUES (?, ?, ?, ?)"
        ).bind(id, mes, n, importe),
        env.DB.prepare(
          `INSERT INTO historial_cambios (usuario_id, accion, tabla, registro_id, antes_json, despues_json)
           VALUES (?, 'alta', 'sesiones_esperadas', last_insert_rowid(), NULL, ?)`
        ).bind(ctx.usuario.id, JSON.stringify({ paciente_id: id, mes, ...nuevo, tarifa_sesion_centimos: tarifa })),
      ]);
    } catch {
      // UNIQUE (paciente_id, mes): otra persona lo ha apuntado a la vez.
      return error("Otra persona acaba de apuntar las sesiones de este mes. Recarga la página.", 409);
    }
    return json({ sesiones: { mes, ...nuevo } }, 201);
  }

  const antes = { mes, n_sesiones: actual.n_sesiones, importe_esperado_centimos: actual.importe_esperado_centimos };
  const despues = { mes, ...nuevo, tarifa_sesion_centimos: tarifa };
  const [actualizacion] = await env.DB.batch([
    env.DB.prepare(
      `UPDATE sesiones_esperadas SET n_sesiones = ?, importe_esperado_centimos = ?
        WHERE id = ? AND n_sesiones = ? AND importe_esperado_centimos = ?`
    ).bind(n, importe, actual.id, actual.n_sesiones, actual.importe_esperado_centimos),
    env.DB.prepare(
      `INSERT INTO historial_cambios (usuario_id, accion, tabla, registro_id, antes_json, despues_json)
       SELECT ?, 'edicion', 'sesiones_esperadas', ?, ?, ? WHERE changes() = 1`
    ).bind(ctx.usuario.id, actual.id, JSON.stringify(antes), JSON.stringify(despues)),
  ]);
  if (actualizacion.meta.changes !== 1) return error("Otra persona acaba de cambiar estas sesiones. Recarga la página.", 409);
  return json({ sesiones: { mes, ...nuevo } });
}

// GET /api/pacientes/:id/sesiones/historial → cambios de las sesiones esperadas de este paciente
// (todas los meses), del más antiguo al más reciente.
export async function historialSesiones(request, env, ctx) {
  const id = idValido(ctx.params.id);
  if (!id) return error("Paciente no válido.", 400);
  if (!(await env.DB.prepare("SELECT 1 FROM pacientes WHERE id = ?").bind(id).first())) return error("El paciente no existe.", 404);
  const { results } = await env.DB.prepare(
    `SELECT h.id, h.accion, h.fecha, h.antes_json, h.despues_json, s.mes, u.nombre AS usuario_nombre
       FROM historial_cambios h
       JOIN sesiones_esperadas s ON s.id = h.registro_id
       LEFT JOIN usuarios u ON u.id = h.usuario_id
      WHERE h.tabla = 'sesiones_esperadas' AND s.paciente_id = ?
      ORDER BY h.id`
  ).bind(id).all();
  return json({
    entradas: results.map((h) => ({
      id: h.id,
      accion: h.accion,
      fecha: h.fecha,
      mes: h.mes,
      usuario_nombre: h.usuario_nombre,
      antes: JSON.parse(h.antes_json || "null"),
      despues: JSON.parse(h.despues_json || "null"),
    })),
  });
}

// ───────────── Sesiones del mes (todos los pacientes) ─────────────
// Para cada paciente: sesiones y esperado del mes, lo pagado en el mes, y el saldo acumulado HASTA ese
// mes (mismo cálculo que el registro de cada paciente). Salen los pacientes activos y, además, los
// inactivos que tengan sesiones o pagos ese mes (para que no desaparezca dinero de la lista).
// También se usa para el resumen de Inicio (paso 3.4).
export async function calcularMes(env, mes) {
  const anterior = sumarMeses(mes, -1);
  const [pacientes, delMes, delAnterior, pagosMes, esperadoAcum, pagadoAcum] = await env.DB.batch([
    env.DB.prepare(`SELECT ${CAMPOS_PACIENTE} FROM pacientes`),
    env.DB.prepare("SELECT paciente_id, n_sesiones, importe_esperado_centimos FROM sesiones_esperadas WHERE mes = ?").bind(mes),
    env.DB.prepare("SELECT paciente_id, n_sesiones FROM sesiones_esperadas WHERE mes = ?").bind(anterior),
    env.DB.prepare(
      `SELECT paciente_id, SUM(importe_centimos) AS pagado, COUNT(*) AS n FROM pagos
        WHERE anulado_en IS NULL AND substr(fecha_pago, 1, 7) = ? GROUP BY paciente_id`
    ).bind(mes),
    env.DB.prepare(
      "SELECT paciente_id, SUM(importe_esperado_centimos) AS total FROM sesiones_esperadas WHERE mes <= ? GROUP BY paciente_id"
    ).bind(mes),
    env.DB.prepare(
      `SELECT paciente_id, SUM(importe_centimos) AS total FROM pagos
        WHERE anulado_en IS NULL AND substr(fecha_pago, 1, 7) <= ? GROUP BY paciente_id`
    ).bind(mes),
  ]);
  const mapa = (res) => new Map(res.results.map((f) => [f.paciente_id, f]));
  const [sMes, sAnt, pMes, eAcum, pAcum] = [delMes, delAnterior, pagosMes, esperadoAcum, pagadoAcum].map(mapa);

  const filas = [];
  for (const p of pacientes.results) {
    const s = sMes.get(p.id);
    const pago = pMes.get(p.id);
    if (!p.activo && !s && !pago) continue;
    const esperado = s ? s.importe_esperado_centimos : 0;
    const pagado = pago ? pago.pagado : 0;
    filas.push({
      paciente: { ...p, activo: !!p.activo },
      registrado: !!s,
      n_sesiones: s ? s.n_sesiones : 0,
      n_sesiones_mes_anterior: sAnt.has(p.id) ? sAnt.get(p.id).n_sesiones : null,
      importe_esperado_centimos: esperado,
      pagado_centimos: pagado,
      n_pagos: pago ? pago.n : 0,
      diferencia_centimos: pagado - esperado,
      porcentaje_pagado: porcentaje(pagado, esperado),
      saldo_centimos: (pAcum.get(p.id)?.total || 0) - (eAcum.get(p.id)?.total || 0),
    });
  }
  return filas;
}

// GET /api/registro/:mes  (el mes 'AAAA-MM' no es un dato de pacientes: puede ir en la ruta)
export async function verMes(request, env, ctx) {
  const mes = ctx.params.mes;
  const hoy = mesActual();
  if (!mesValido(mes) || mes < MES_MINIMO || mes > sumarMeses(hoy, MESES_FUTUROS)) return error("El mes no es válido.", 400);
  return json({ mes, mes_actual: hoy, filas: await calcularMes(env, mes) });
}
