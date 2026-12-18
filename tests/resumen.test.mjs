// Fase 3, paso 3.4: resumen del mes en Inicio. Datos inventados.
// La base de pruebas es compartida por todas las suites (se ejecutan de una en una), así que se
// comprueba la DIFERENCIA entre el resumen antes y después de crear los datos de esta suite.
import { pedir, entrar, comprobar, terminar, sufijo } from "./ayudas.mjs";
const hoy = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Madrid" }).format(new Date());
const mesHoy = hoy.slice(0, 7);
const sumarMeses = (mes, n) => {
  const [a, m] = mes.split("-").map(Number);
  const f = new Date(Date.UTC(a, m - 1 + n, 1));
  return `${f.getUTCFullYear()}-${String(f.getUTCMonth() + 1).padStart(2, "0")}`;
};
const mesPasado = sumarMeses(mesHoy, -1);
const admin = await entrar("test-admin");
const lectura = await entrar("test-lectura");
const resumen = async (cookie = admin) => (await pedir("/api/resumen", { cookie })).cuerpo;

let r = await pedir("/api/resumen", { cookie: lectura });
comprobar("Lectura SÍ ve el resumen (200, sin caché)", r.estado === 200 && r.cabeceras.get("cache-control") === "no-store", r.estado);
comprobar("Sin sesión: 401", (await pedir("/api/resumen")).estado === 401);
comprobar("Es del mes actual", r.cuerpo.mes === mesHoy);
const antes = r.cuerpo;

const crear = async (nombre, tarifa) =>
  (await pedir("/api/pacientes", { metodo: "POST", cookie: admin, datos: { nombre_completo: `${nombre} ${sufijo}`, tarifa_sesion_centimos: tarifa } })).cuerpo.paciente;
const pagar = async (p, fecha, importe) =>
  (await pedir("/api/pagos", { metodo: "POST", cookie: admin, datos: { paciente_id: p.id, fecha_pago: fecha, importe_centimos: importe, confirmar_duplicado: true } })).cuerpo.pago;
const sesiones = (p, mes, n) => pedir(`/api/pacientes/${p.id}/sesiones`, { metodo: "POST", cookie: admin, datos: { mes, n_sesiones: n } });

// Inés: 4 × 50 € = 200 € este mes, paga 120 € → debe 80 €.
const ines = await crear("Resumen Inés Inventada", 5000);
await sesiones(ines, mesHoy, 4);
const p1 = await pagar(ines, hoy, 12000);
// Jorge: 2 × 60 € = 120 €, paga 120 € (revisado) → al día.
const jorge = await crear("Resumen Jorge Inventado", 6000);
await sesiones(jorge, mesHoy, 2);
const p2 = await pagar(jorge, hoy, 12000);
await pedir(`/api/pagos/${p2.id}/estado`, { metodo: "POST", cookie: admin, datos: { estado: "revisado" } });
// Kira: no tiene sesiones apuntadas este mes; un pago sin revisar del mes pasado y uno anulado de este.
const kira = await crear("Resumen Kira Inventada", 5500);
await pagar(kira, `${mesPasado}-10`, 5500);
const anulado = await pagar(kira, hoy, 9900);
await pedir(`/api/pagos/${anulado.id}/anular`, { metodo: "POST", cookie: admin, datos: { motivo: "Prueba inventada" } });
// Luis: debía 100 € el mes pasado (sin sesiones este mes) → cuenta como pendiente.
const luis = await crear("Resumen Luis Inventado", 5000);
await sesiones(luis, mesPasado, 2);
// Sesiones previstas para el mes que viene: no cuentan como pendiente hoy.
await sesiones(jorge, sumarMeses(mesHoy, 1), 4);

const despues = await resumen(lectura);
const d = (campo) => despues[campo] - antes[campo];
comprobar("Cobrado del mes: +240 € (el anulado y el del mes pasado no cuentan)", d("cobrado_centimos") === 24000, d("cobrado_centimos"));
comprobar("Número de pagos del mes: +2", d("n_pagos") === 2, d("n_pagos"));
comprobar("Pagos sin revisar del mes: +1 (el de Jorge ya está revisado)", d("pagos_sin_revisar") === 1, d("pagos_sin_revisar"));
comprobar("Pagos sin revisar de meses anteriores: +1", d("pagos_sin_revisar_anteriores") === 1, d("pagos_sin_revisar_anteriores"));
comprobar("Esperado del mes: +320 €", d("esperado_centimos") === 32000, d("esperado_centimos"));
comprobar("Pacientes con importe pendiente: +2 (Inés y Luis; no Jorge ni Kira)", d("pacientes_con_pendiente") === 2, d("pacientes_con_pendiente"));
comprobar("Importe pendiente: +180 € (80 € + 100 €)", d("importe_pendiente_centimos") === 18000, d("importe_pendiente_centimos"));
comprobar("Pacientes activos sin sesiones apuntadas: +2 (Kira y Luis)", d("pacientes_sin_sesiones") === 2, d("pacientes_sin_sesiones"));

// Coincide con «Sesiones del mes» (es la lista a la que enlaza).
const mes = (await pedir(`/api/registro/${mesHoy}`, { cookie: admin })).cuerpo.filas;
const deuda = mes.filter((f) => f.saldo_centimos < 0);
comprobar("Mismo número de pacientes con importe pendiente que «Sesiones del mes»", deuda.length === despues.pacientes_con_pendiente);
comprobar("Mismo importe pendiente total", deuda.reduce((s, f) => s - f.saldo_centimos, 0) === despues.importe_pendiente_centimos);

// Al revisar el pago de Inés baja el contador.
await pedir(`/api/pagos/${p1.id}/estado`, { metodo: "POST", cookie: admin, datos: { estado: "revisado" } });
comprobar("Al revisar un pago, «sin revisar» baja en 1", (await resumen()).pagos_sin_revisar === despues.pagos_sin_revisar - 1);

terminar();
