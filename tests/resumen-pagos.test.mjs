// Fase 4, paso 4.3: datos del documento «Resumen de pagos». Datos inventados.
import { pedir, entrar, comprobar, terminar, sufijo } from "./ayudas.mjs";
const hoy = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Madrid" }).format(new Date());
const mesHoy = hoy.slice(0, 7);
const sumarMeses = (mes, n) => {
  const [a, m] = mes.split("-").map(Number);
  const f = new Date(Date.UTC(a, m - 1 + n, 1));
  return `${f.getUTCFullYear()}-${String(f.getUTCMonth() + 1).padStart(2, "0")}`;
};
const [m4, m3, m2, m1] = [-4, -3, -2, -1].map((n) => sumarMeses(mesHoy, n));
const admin = await entrar("test-admin");
const lectura = await entrar("test-lectura");

const pac = (await pedir("/api/pacientes", { metodo: "POST", cookie: admin, datos: { nombre_completo: `Resumen Pagos Inventado ${sufijo}`, tarifa_sesion_centimos: 5000 } })).cuerpo.paciente;
const sesiones = (mes, n) => pedir(`/api/pacientes/${pac.id}/sesiones`, { metodo: "POST", cookie: admin, datos: { mes, n_sesiones: n } });
const pagar = async (fecha, importe, extra = {}) =>
  (await pedir("/api/pagos", { metodo: "POST", cookie: admin, datos: { paciente_id: pac.id, fecha_pago: fecha, importe_centimos: importe, confirmar_duplicado: true, ...extra } })).cuerpo.pago;
const resumen = (desde, hasta, cookie = admin, id = pac.id) => pedir(`/api/pacientes/${id}/resumen-pagos?desde=${desde}&hasta=${hasta}`, { cookie });

// Hace 4 meses: 4 × 50 = 200 €, paga 150 € (saldo −50 €).
await sesiones(m4, 4);
await pagar(`${m4}-05`, 15000);
// Hace 3 meses: 2 × 50 = 100 €, paga 100 € en dos pagos + uno anulado.
await sesiones(m3, 2);
await pagar(`${m3}-20`, 4000, { hora_pago: "18:00", pagado_por: "Madre", concepto: "Sesiones inventadas" });
await pagar(`${m3}-03`, 6000);
const anulado = await pagar(`${m3}-10`, 9900);
await pedir(`/api/pagos/${anulado.id}/anular`, { metodo: "POST", cookie: admin, datos: { motivo: "Prueba inventada" } });
// Hace 2 meses: nada. Mes pasado: 3 × 50 = 150 €, paga 200 €.
await sesiones(m1, 3);
await pagar(`${m1}-12`, 20000);

// ── Permisos y validación ──
let r = await resumen(m3, m1, lectura);
comprobar("Lectura SÍ puede ver el resumen (200, sin caché)", r.estado === 200 && r.cabeceras.get("cache-control") === "no-store", r.estado);
comprobar("Sin sesión: 401", (await resumen(m3, m1, "")).estado === 401);
comprobar("Paciente inexistente: 404", (await resumen(m3, m1, admin, 999999)).estado === 404);
for (const [d, h, desc] of [
  ["2026-13", m1, "mes imposible"],
  [m1, "abc", "fin no válido"],
  [m1, m3, "inicio posterior al fin"],
  [mesHoy, sumarMeses(mesHoy, 1), "periodo que acaba en el futuro"],
  [sumarMeses(mesHoy, -36), mesHoy, "más de 36 meses"],
  ["1999-12", "2000-01", "antes del 2000"],
]) {
  comprobar(`Rechaza ${desc} (400)`, (await resumen(d, h)).estado === 400);
}
comprobar("Sin parámetros: 400", (await pedir(`/api/pacientes/${pac.id}/resumen-pagos`, { cookie: admin })).estado === 400);
comprobar("36 meses justos sí se admiten", (await resumen(sumarMeses(mesHoy, -35), mesHoy)).estado === 200);

// ── Periodo de 3 meses (hace 3 meses → mes pasado) ──
const d = r.cuerpo;
comprobar("Datos del paciente (con tarifa) y periodo", d.paciente.id === pac.id && d.paciente.tarifa_sesion_centimos === 5000 && d.desde === m3 && d.hasta === m1);
comprobar("Saldo anterior al periodo: −50 € (lo que quedó a deber antes)", d.saldo_anterior_centimos === -5000, d.saldo_anterior_centimos);
comprobar("Salen los 3 meses, también el que no tiene nada", d.meses.map((m) => m.mes).join() === [m3, m2, m1].join() && d.meses[1].importe_esperado_centimos === 0 && d.meses[1].pagado_centimos === 0);
comprobar("Hace 3 meses: 2 sesiones, 100 € esperados, 100 € pagados (el anulado no cuenta)",
  d.meses[0].n_sesiones === 2 && d.meses[0].importe_esperado_centimos === 10000 && d.meses[0].pagado_centimos === 10000 && d.meses[0].n_pagos === 2, JSON.stringify(d.meses[0]));
comprobar("Totales: 5 sesiones, 250 € esperados, 300 € pagados, +50 €",
  d.totales.n_sesiones === 5 && d.totales.importe_esperado_centimos === 25000 && d.totales.pagado_centimos === 30000 && d.totales.diferencia_centimos === 5000, JSON.stringify(d.totales));
comprobar("Saldo al final del periodo: 0 € (−50 + 50)", d.saldo_final_centimos === 0, d.saldo_final_centimos);
comprobar("Lista de pagos: 3, sin el anulado, por fecha", d.pagos.length === 3 && d.pagos.map((p) => p.importe_centimos).join() === "6000,4000,20000", JSON.stringify(d.pagos.map((p) => p.importe_centimos)));
comprobar("Cada pago lleva fecha, hora, quién paga y concepto", d.pagos[1].hora_pago === "18:00" && d.pagos[1].pagado_por === "Madre" && d.pagos[1].concepto === "Sesiones inventadas");
comprobar("Nunca devuelve rutas ni huellas de justificantes", !JSON.stringify(d).includes("imagen") && !JSON.stringify(d).includes("hash"));

// ── Coincide con el Registro ──
const reg = (await pedir(`/api/pacientes/${pac.id}/registro`, { cookie: admin })).cuerpo;
comprobar("El saldo final coincide con el saldo acumulado del Registro en ese mes", reg.meses.find((m) => m.mes === m1).saldo_centimos === d.saldo_final_centimos);

// ── Un solo mes ──
r = await resumen(m4, m4);
comprobar("Un solo mes: saldo anterior 0 €, 1 mes, 1 pago, saldo final −50 €",
  r.cuerpo.saldo_anterior_centimos === 0 && r.cuerpo.meses.length === 1 && r.cuerpo.pagos.length === 1 && r.cuerpo.saldo_final_centimos === -5000, JSON.stringify(r.cuerpo).slice(0, 200));
comprobar("Incluye los datos de la clínica (o null si aún no se han escrito)", "clinica" in r.cuerpo);

terminar();
