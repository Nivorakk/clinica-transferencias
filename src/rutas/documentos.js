// Fase 4, paso 4.3: datos del documento «Resumen de pagos» de un paciente (docs/plan-fase4.md).
// El PDF lo genera el navegador (diálogo de impresión → «Guardar como PDF»); aquí solo se calculan los datos.
// Ver: admin y lectura (opción A: lectura ve la vista previa; el botón de descarga es solo de admin).
//
// GET /api/pacientes/:id/resumen-pagos?desde=AAAA-MM&hasta=AAAA-MM
// En la dirección solo van el id opaco y los meses (nunca nombres ni datos del paciente).
import { json, error, idValido } from "../lib/util.js";
import { mesActual, sumarMeses, calcularRegistro } from "./registro.js";

const MES = /^\d{4}-(0[1-9]|1[0-2])$/;
export const MESES_MAXIMOS = 36; // un periodo de hasta 3 años

export async function resumenPagos(request, env, ctx) {
  const id = idValido(ctx.params.id);
  if (!id) return error("Paciente no válido.", 400);
  const url = new URL(request.url);
  const desde = url.searchParams.get("desde") || "";
  const hasta = url.searchParams.get("hasta") || "";
  const hoy = mesActual();
  if (!MES.test(desde) || !MES.test(hasta) || desde < "2000-01") return error("El periodo no es válido.", 400);
  if (desde > hasta) return error("El mes de inicio no puede ser posterior al de fin.", 400);
  if (hasta > hoy) return error("El periodo no puede terminar después del mes actual.", 400);
  if (sumarMeses(desde, MESES_MAXIMOS - 1) < hasta) return error(`El periodo puede tener como mucho ${MESES_MAXIMOS} meses.`, 400);

  const paciente = await env.DB.prepare(
    "SELECT id, nombre_completo, tarifa_sesion_centimos, activo FROM pacientes WHERE id = ?"
  ).bind(id).first();
  if (!paciente) return error("El paciente no existe.", 404);

  const [registro, pagos, clinica] = await Promise.all([
    calcularRegistro(env, id, hasta),
    env.DB.prepare(
      `SELECT id, fecha_pago, hora_pago, pagado_por, concepto, importe_centimos FROM pagos
        WHERE paciente_id = ? AND anulado_en IS NULL AND fecha_pago >= ? AND fecha_pago <= ?
        ORDER BY fecha_pago, hora_pago, id`
    ).bind(id, `${desde}-01`, `${hasta}-31`).all(),
    env.DB.prepare(
      "SELECT nombre, nif, direccion, telefono, correo, registro_sanitario FROM clinica WHERE id = 1"
    ).first(),
  ]);

  // Saldo anterior = saldo acumulado al final del mes anterior al periodo (mismo cálculo que el Registro).
  const anteriores = registro.meses.filter((m) => m.mes < desde);
  const saldoAnterior = anteriores.length ? anteriores.at(-1).saldo_centimos : 0;

  // Todos los meses del periodo, también los que no tienen nada (salen a cero).
  const porMes = new Map(registro.meses.map((m) => [m.mes, m]));
  const meses = [];
  for (let mes = desde; mes <= hasta; mes = sumarMeses(mes, 1)) {
    const m = porMes.get(mes);
    meses.push({
      mes,
      n_sesiones: m?.n_sesiones || 0,
      importe_esperado_centimos: m?.importe_esperado_centimos || 0,
      pagado_centimos: m?.pagado_centimos || 0,
      n_pagos: m?.n_pagos || 0,
      diferencia_centimos: m?.diferencia_centimos || 0,
    });
  }
  const suma = (campo) => meses.reduce((s, m) => s + m[campo], 0);
  const totales = {
    n_sesiones: suma("n_sesiones"),
    importe_esperado_centimos: suma("importe_esperado_centimos"),
    pagado_centimos: suma("pagado_centimos"),
    diferencia_centimos: suma("diferencia_centimos"),
  };

  return json({
    paciente: { ...paciente, activo: !!paciente.activo },
    clinica: clinica || null,
    desde,
    hasta,
    saldo_anterior_centimos: saldoAnterior,
    meses,
    pagos: pagos.results,
    totales,
    saldo_final_centimos: saldoAnterior + totales.diferencia_centimos,
  });
}
