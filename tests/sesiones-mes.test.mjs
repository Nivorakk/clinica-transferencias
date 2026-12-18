// Fase 3, paso 3.3: «Sesiones del mes» (todos los pacientes de un mes). Datos inventados.
import { pedir, entrar, comprobar, terminar, sufijo } from "./ayudas.mjs";
const hoy = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Madrid" }).format(new Date());
const mesHoy = hoy.slice(0, 7);
const sumarMeses = (mes, n) => {
  const [a, m] = mes.split("-").map(Number);
  const f = new Date(Date.UTC(a, m - 1 + n, 1));
  return `${f.getUTCFullYear()}-${String(f.getUTCMonth() + 1).padStart(2, "0")}`;
};
const mesPasado = sumarMeses(mesHoy, -1);
const haceDos = sumarMeses(mesHoy, -2);
const admin = await entrar("test-admin");
const lectura = await entrar("test-lectura");

const crear = async (nombre, tarifa, activo = true) => {
  const p = (await pedir("/api/pacientes", { metodo: "POST", cookie: admin, datos: { nombre_completo: `${nombre} ${sufijo}`, tarifa_sesion_centimos: tarifa } })).cuerpo.paciente;
  if (!activo) await pedir(`/api/pacientes/${p.id}`, { metodo: "PUT", cookie: admin, datos: { nombre_completo: p.nombre_completo, tarifa_sesion_centimos: tarifa, pagadores_habituales: "", activo: false } });
  return p;
};
const sesiones = (p, mes, n) => pedir(`/api/pacientes/${p.id}/sesiones`, { metodo: "POST", cookie: admin, datos: { mes, n_sesiones: n } });
const pagar = (p, fecha, importe) => pedir("/api/pagos", { metodo: "POST", cookie: admin, datos: { paciente_id: p.id, fecha_pago: fecha, importe_centimos: importe, confirmar_duplicado: true } });
const verMes = async (mes, cookie = admin) => pedir(`/api/registro/${mes}`, { cookie });
const filaDe = (r, p) => r.cuerpo.filas.find((f) => f.paciente.id === p.id);
const dia = (mes) => (mes === mesHoy ? hoy : `${mes}-10`);

const ana = await crear("Mes Ana Inventada", 6000);
const bruno = await crear("Mes Bruno Inventado", 5000);
const sinNada = await crear("Mes Carla Inventada", 4500);
const inactivoSinNada = await crear("Mes Dario Inventado", 5000, false);
const inactivoConPago = await crear("Mes Elsa Inventada", 5000, false);

// Ana: hace dos meses 4 × 60 = 240 €, paga 200 €. Mes pasado 2 × 60 = 120 €, paga 160 € (se pone al día).
await sesiones(ana, haceDos, 4);
await pagar(ana, dia(haceDos), 20000);
await sesiones(ana, mesPasado, 2);
await pagar(ana, dia(mesPasado), 16000);
// Bruno: mes pasado 3 × 50 = 150 €, paga 100 € y un pago anulado que no cuenta.
await sesiones(bruno, mesPasado, 3);
await pagar(bruno, dia(mesPasado), 10000);
const anulado = (await pagar(bruno, dia(mesPasado), 5000)).cuerpo.pago;
await pedir(`/api/pagos/${anulado.id}/anular`, { metodo: "POST", cookie: admin, datos: { motivo: "Prueba inventada" } });
// Elsa (inactiva) pagó el mes pasado.
await pagar(inactivoConPago, dia(mesPasado), 3000);

// ── Permisos y validación ──
let r = await verMes(mesPasado, lectura);
comprobar("Lectura SÍ puede ver las sesiones del mes (200, sin caché)", r.estado === 200 && r.cabeceras.get("cache-control") === "no-store", r.estado);
comprobar("Sin sesión: 401", (await pedir(`/api/registro/${mesPasado}`)).estado === 401);
for (const [mes, desc] of [["2026-13", "mes imposible"], ["abc", "texto"], ["1999-12", "anterior al 2000"], [sumarMeses(mesHoy, 13), "más de un año por delante"]]) {
  comprobar(`Rechaza ${desc} (400)`, (await verMes(mes)).estado === 400);
}
comprobar("Devuelve el mes pedido y el mes actual", r.cuerpo.mes === mesPasado && r.cuerpo.mes_actual === mesHoy);

// ── Contenido del mes pasado ──
const a = filaDe(r, ana);
comprobar("Ana: 2 sesiones, esperado 120 €, pagado 160 €, diferencia +40 €, 133 %",
  a?.registrado && a.n_sesiones === 2 && a.importe_esperado_centimos === 12000 && a.pagado_centimos === 16000 && a.diferencia_centimos === 4000 && a.porcentaje_pagado === 133, JSON.stringify(a));
comprobar("Ana: saldo acumulado hasta ese mes 0 € (debía 40 € de antes)", a.saldo_centimos === 0, a.saldo_centimos);
comprobar("Ana: sesiones del mes anterior (4) para «rellenar con el mes anterior»", a.n_sesiones_mes_anterior === 4);
const b = filaDe(r, bruno);
comprobar("Bruno: pagado 100 € (el anulado no cuenta), 1 pago, saldo −50 €",
  b.pagado_centimos === 10000 && b.n_pagos === 1 && b.saldo_centimos === -5000 && b.porcentaje_pagado === 66, JSON.stringify(b));
comprobar("Bruno: sin sesiones el mes anterior → null", b.n_sesiones_mes_anterior === null);
const c = filaDe(r, sinNada);
comprobar("Paciente activo sin nada: sale con todo a 0 y sin porcentaje", c && !c.registrado && c.importe_esperado_centimos === 0 && c.pagado_centimos === 0 && c.porcentaje_pagado === null);
comprobar("Inactivo sin sesiones ni pagos ese mes: NO sale", !filaDe(r, inactivoSinNada));
const e = filaDe(r, inactivoConPago);
comprobar("Inactivo con un pago ese mes: SÍ sale (marcado inactivo)", e && e.paciente.activo === false && e.pagado_centimos === 3000);
comprobar("Cada fila lleva la tarifa del paciente", a.paciente.tarifa_sesion_centimos === 6000 && b.paciente.tarifa_sesion_centimos === 5000);

// ── Coincide con el registro de cada paciente ──
const reg = (await pedir(`/api/pacientes/${ana.id}/registro`, { cookie: admin })).cuerpo;
const mesReg = reg.meses.find((m) => m.mes === mesPasado);
comprobar("Mismo saldo acumulado que en la pantalla Registro", mesReg.saldo_centimos === a.saldo_centimos && mesReg.diferencia_centimos === a.diferencia_centimos);
r = await verMes(haceDos);
comprobar("Hace dos meses Ana debía 40 € (saldo hasta ese mes)", filaDe(r, ana).saldo_centimos === -4000, filaDe(r, ana).saldo_centimos);
comprobar("Hace dos meses Elsa (inactiva, sin nada ese mes) no sale", !filaDe(r, inactivoConPago));

// ── Apuntar varias sesiones del mes (el navegador usa la misma ruta del 3.1) ──
for (const [p, n] of [[ana, 3], [bruno, 2], [sinNada, 4]]) await sesiones(p, mesHoy, n);
r = await verMes(mesHoy);
comprobar("Tras apuntar este mes: 180 €, 100 € y 180 € esperados",
  filaDe(r, ana).importe_esperado_centimos === 18000 && filaDe(r, bruno).importe_esperado_centimos === 10000 && filaDe(r, sinNada).importe_esperado_centimos === 18000);
comprobar("Mes anterior: Ana 2, Bruno 3, Carla ninguno",
  filaDe(r, ana).n_sesiones_mes_anterior === 2 && filaDe(r, bruno).n_sesiones_mes_anterior === 3 && filaDe(r, sinNada).n_sesiones_mes_anterior === null);
comprobar("Saldo de Bruno este mes: −50 € − 100 € = −150 €", filaDe(r, bruno).saldo_centimos === -15000);
comprobar("Lectura sigue sin poder apuntar (403)", (await pedir(`/api/pacientes/${ana.id}/sesiones`, { metodo: "POST", cookie: lectura, datos: { mes: mesHoy, n_sesiones: 9 } })).estado === 403);
comprobar("Un mes futuro (dentro de un año) se puede consultar", (await verMes(sumarMeses(mesHoy, 12))).estado === 200);

terminar();
