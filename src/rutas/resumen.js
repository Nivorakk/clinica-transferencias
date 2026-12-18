// Fase 3, paso 3.4: resumen del mes actual para la pantalla de Inicio (admin y lectura).
// Usa el mismo cálculo que «Sesiones del mes» (calcularMes), así que las cifras coinciden.
import { json } from "../lib/util.js";
import { mesActual, calcularMes } from "./registro.js";

// GET /api/resumen
export async function ver(request, env) {
  const mes = mesActual();
  const [filas, pagos] = await Promise.all([
    calcularMes(env, mes),
    env.DB.batch([
      env.DB.prepare(
        `SELECT COALESCE(SUM(importe_centimos), 0) AS total, COUNT(*) AS n,
                COALESCE(SUM(estado = 'pendiente'), 0) AS pendientes
           FROM pagos WHERE anulado_en IS NULL AND substr(fecha_pago, 1, 7) = ?`
      ).bind(mes),
      // Pagos sin revisar de meses anteriores (para no olvidarlos).
      env.DB.prepare(
        `SELECT COUNT(*) AS n FROM pagos
          WHERE anulado_en IS NULL AND estado = 'pendiente' AND substr(fecha_pago, 1, 7) < ?`
      ).bind(mes),
    ]),
  ]);
  const [delMes, anteriores] = pagos.map((r) => r.results[0]);
  const conPendiente = filas.filter((f) => f.saldo_centimos < 0);
  return json({
    mes,
    cobrado_centimos: delMes.total,
    n_pagos: delMes.n,
    pagos_sin_revisar: delMes.pendientes,
    pagos_sin_revisar_anteriores: anteriores.n,
    esperado_centimos: filas.reduce((s, f) => s + f.importe_esperado_centimos, 0),
    pacientes_con_pendiente: conPendiente.length,
    importe_pendiente_centimos: conPendiente.reduce((s, f) => s - f.saldo_centimos, 0),
    pacientes_sin_sesiones: filas.filter((f) => f.paciente.activo && !f.registrado).length,
  });
}
