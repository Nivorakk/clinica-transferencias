// Fase 3, paso 3.1: sesiones esperadas por paciente y mes frente a lo pagado (API).
import { pedir, entrar, sql, comprobar, terminar, sufijo } from "./ayudas.mjs";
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
const pac = (await pedir("/api/pacientes", { metodo: "POST", cookie: admin, datos: { nombre_completo: `Registro Inventado ${sufijo}`, tarifa_sesion_centimos: 6000 } })).cuerpo.paciente;
const guardar = (datos, cookie = admin, id = pac.id) => pedir(`/api/pacientes/${id}/sesiones`, { metodo: "POST", cookie, datos });
const registro = async (cookie = admin) => (await pedir(`/api/pacientes/${pac.id}/registro`, { cookie })).cuerpo;
const delMes = (r, mes) => r.meses.find((m) => m.mes === mes);
const pagar = (fecha, importe) => pedir("/api/pagos", { metodo: "POST", cookie: admin, datos: { paciente_id: pac.id, fecha_pago: fecha, importe_centimos: importe, confirmar_duplicado: true } });

// ── Permisos ──
comprobar("Lectura NO puede apuntar sesiones (403)", (await guardar({ mes: haceDos, n_sesiones: 4, importe_esperado_centimos: 24000 }, lectura)).estado === 403);
comprobar("Sin sesión: 401", (await guardar({ mes: haceDos, n_sesiones: 4, importe_esperado_centimos: 24000 }, "")).estado === 401);
let r = await pedir(`/api/pacientes/${pac.id}/registro`, { cookie: lectura });
comprobar("Lectura SÍ puede ver el registro (200, sin caché)", r.estado === 200 && r.cabeceras.get("cache-control") === "no-store", r.estado);
comprobar("Sin sesión no se ve el registro (401)", (await pedir(`/api/pacientes/${pac.id}/registro`)).estado === 401);
comprobar("Paciente inexistente: 404", (await pedir(`/api/pacientes/999999/registro`, { cookie: admin })).estado === 404);
comprobar("Registro vacío: solo el mes actual, a cero", r.cuerpo.meses?.length === 1 && r.cuerpo.meses[0].mes === mesHoy && r.cuerpo.saldo_actual_centimos === 0);

// ── Validaciones ──
for (const [datos, desc] of [
  [{ mes: "2026-13", n_sesiones: 1 }, "mes imposible"],
  [{ mes: "13/2026", n_sesiones: 1 }, "mes en otro formato"],
  [{ mes: "1999-12", n_sesiones: 1 }, "mes anterior al 2000"],
  [{ mes: sumarMeses(mesHoy, 13), n_sesiones: 1 }, "más de un año por delante"],
  [{ mes: haceDos, n_sesiones: -1 }, "sesiones negativas"],
  [{ mes: haceDos, n_sesiones: 32 }, "32 sesiones"],
  [{ mes: haceDos, n_sesiones: 2.5 }, "sesiones con decimales"],
  [{ mes: haceDos, n_sesiones: "4" }, "sesiones como texto"],
  [{ mes: haceDos }, "sin sesiones"],
]) {
  r = await guardar(datos);
  comprobar(`Rechaza ${desc} (400)`, r.estado === 400, `${r.estado} ${r.cuerpo.error}`);
}
comprobar("Paciente inexistente al apuntar: 404", (await guardar({ mes: haceDos, n_sesiones: 1 }, admin, 999999)).estado === 404);
comprobar("Tras los rechazos no hay nada guardado", sql(`SELECT COUNT(*) n FROM sesiones_esperadas WHERE paciente_id=${pac.id}`)[0].n === 0);

// ── Alta: el importe lo calcula el Worker (sesiones × tarifa) ──
r = await guardar({ mes: haceDos, n_sesiones: 6, importe_esperado_centimos: 1 });
comprobar("6 sesiones × 60 €: se guarda (201) con 360 € (ignora el importe que mande el navegador)", r.estado === 201 && r.cuerpo.sesiones?.importe_esperado_centimos === 36000, JSON.stringify(r.cuerpo));
comprobar("…y en la base de datos también son 360 € (en céntimos)", sql(`SELECT importe_esperado_centimos i FROM sesiones_esperadas WHERE paciente_id=${pac.id} AND mes='${haceDos}'`)[0].i === 36000);
const idFila = (mes) => sql(`SELECT id FROM sesiones_esperadas WHERE paciente_id=${pac.id} AND mes='${mes}'`)[0].id;
const historialDe = (mes) => sql(`SELECT accion, antes_json, despues_json FROM historial_cambios WHERE tabla='sesiones_esperadas' AND registro_id=${idFila(mes)} ORDER BY id`);
let h = historialDe(haceDos);
comprobar("Historial: «alta» con paciente, mes, sesiones, importe y la tarifa usada",
  h.length === 1 && h[0].accion === "alta" && h[0].antes_json === null &&
  h[0].despues_json === JSON.stringify({ paciente_id: pac.id, mes: haceDos, n_sesiones: 6, importe_esperado_centimos: 36000, tarifa_sesion_centimos: 6000 }), JSON.stringify(h));

// ── Edición ──
await guardar({ mes: mesPasado, n_sesiones: 4 });
r = await guardar({ mes: mesPasado, n_sesiones: 4 });
comprobar("Guardar las mismas sesiones: sin cambios y sin historial nuevo", r.cuerpo.sin_cambios === true && historialDe(mesPasado).length === 1);
r = await guardar({ mes: mesPasado, n_sesiones: 3 });
comprobar("Corregir de 4 a 3 sesiones: 200 y 180 €", r.estado === 200 && r.cuerpo.sesiones.importe_esperado_centimos === 18000, r.estado);
h = historialDe(mesPasado).at(-1);
comprobar("Historial: «edicion» con el valor anterior y el nuevo",
  h.accion === "edicion" &&
  h.antes_json === JSON.stringify({ mes: mesPasado, n_sesiones: 4, importe_esperado_centimos: 24000 }) &&
  h.despues_json === JSON.stringify({ mes: mesPasado, n_sesiones: 3, importe_esperado_centimos: 18000, tarifa_sesion_centimos: 6000 }), JSON.stringify(h));
comprobar("Sigue habiendo una sola fila por paciente y mes", sql(`SELECT COUNT(*) n FROM sesiones_esperadas WHERE paciente_id=${pac.id} AND mes='${mesPasado}'`)[0].n === 1);
r = await guardar({ mes: mesPasado, n_sesiones: 0 });
comprobar("Poner a 0 sesiones (en vez de borrar): 200 y 0 €", r.estado === 200 && r.cuerpo.sesiones.importe_esperado_centimos === 0, r.estado);
await guardar({ mes: mesPasado, n_sesiones: 3 });
let borrado = "permitido";
try { sql(`DELETE FROM sesiones_esperadas WHERE paciente_id=${pac.id}`); } catch { borrado = "bloqueado"; }
comprobar("La base de datos impide borrar sesiones esperadas", borrado === "bloqueado");

// ── Esperado frente a pagado ──
// Hace dos meses: esperado 360 €, paga 300 €. Mes pasado: esperado 180 €, paga 240 € (incluye 60 € que debía).
const diaDe = (mes) => (mes === mesHoy ? hoy : `${mes}-15`);
await pagar(diaDe(haceDos), 30000);
await pagar(diaDe(mesPasado), 12000);
await pagar(diaDe(mesPasado), 12000);
const anulado = (await pagar(diaDe(mesPasado), 5000)).cuerpo.pago;
await pedir(`/api/pagos/${anulado.id}/anular`, { metodo: "POST", cookie: admin, datos: { motivo: "Prueba inventada" } });
await guardar({ mes: sumarMeses(mesHoy, 2), n_sesiones: 4 });

let reg = await registro(lectura);
const m2 = delMes(reg, haceDos);
const m1 = delMes(reg, mesPasado);
comprobar("Hace dos meses: esperado 360 €, pagado 300 €, diferencia −60 €", m2?.importe_esperado_centimos === 36000 && m2.pagado_centimos === 30000 && m2.diferencia_centimos === -6000 && m2.n_sesiones === 6, JSON.stringify(m2));
comprobar("Porcentaje pagado 83 % (83,3 redondeado hacia abajo)", m2.porcentaje_pagado === 83, m2.porcentaje_pagado);
comprobar("Mes pasado: 2 pagos, pagado 240 € (el anulado NO cuenta) y 133 %", m1?.pagado_centimos === 24000 && m1.n_pagos === 2 && m1.porcentaje_pagado === 133, JSON.stringify(m1));
comprobar("Saldo acumulado: −60 € y luego 0 € (pagó lo que debía)", m2.saldo_centimos === -6000 && m1.saldo_centimos === 0, `${m2.saldo_centimos} ${m1.saldo_centimos}`);
comprobar("Mes sin nada esperado: porcentaje vacío (null), no «infinito»", delMes(reg, mesHoy)?.porcentaje_pagado === null);
comprobar("Los meses van del más antiguo al más reciente", reg.meses.every((m, i) => !i || m.mes > reg.meses[i - 1].mes));
comprobar("Incluye el mes actual aunque no tenga nada", delMes(reg, mesHoy)?.registrado === false);
comprobar("Incluye meses futuros con sesiones previstas", delMes(reg, sumarMeses(mesHoy, 2))?.importe_esperado_centimos === 24000);
comprobar("…pero el saldo a día de hoy NO cuenta los meses futuros (0 €)", reg.saldo_actual_centimos === 0, reg.saldo_actual_centimos);
comprobar("Devuelve los datos del paciente con su tarifa", reg.paciente?.id === pac.id && reg.paciente.tarifa_sesion_centimos === 6000 && reg.mes_actual === mesHoy);

// ── Cambio de tarifa: los meses ya apuntados conservan su importe ──
r = await pedir(`/api/pacientes/${pac.id}`, { metodo: "PUT", cookie: admin, datos: { nombre_completo: pac.nombre_completo, tarifa_sesion_centimos: 7000, pagadores_habituales: "", activo: true } });
comprobar("Se sube la tarifa a 70 €", r.estado === 200, r.estado);
reg = await registro();
comprobar("Hace dos meses sigue esperando 360 € (no se recalcula)", delMes(reg, haceDos).importe_esperado_centimos === 36000);
r = await guardar({ mes: haceDos, n_sesiones: 6 });
comprobar("Volver a guardar las mismas sesiones tampoco lo recalcula", r.cuerpo.sin_cambios === true && r.cuerpo.sesiones.importe_esperado_centimos === 36000);
r = await guardar({ mes: mesHoy, n_sesiones: 2 });
comprobar("Un mes nuevo usa la tarifa nueva: 2 × 70 € = 140 €", r.estado === 201 && r.cuerpo.sesiones.importe_esperado_centimos === 14000, JSON.stringify(r.cuerpo));
reg = await registro();
comprobar("Saldo a día de hoy: −140 € (debe el mes actual)", reg.saldo_actual_centimos === -14000, reg.saldo_actual_centimos);
// ── Historial de las sesiones (para el botón «Historial» de cada mes) ──
r = await pedir(`/api/pacientes/${pac.id}/sesiones/historial`, { cookie: lectura });
comprobar("Lectura SÍ puede ver el historial de sesiones (200, sin caché)", r.estado === 200 && r.cabeceras.get("cache-control") === "no-store", r.estado);
const delMesPasado = (r.cuerpo.entradas || []).filter((e) => e.mes === mesPasado);
comprobar("Cada entrada dice su mes: el mes pasado tiene alta + 3 correcciones", delMesPasado.length === 4 && delMesPasado[0].accion === "alta" && delMesPasado.slice(1).every((e) => e.accion === "edicion"), delMesPasado.map((e) => e.accion).join(","));
comprobar("…con quién, cuándo y la tarifa usada", delMesPasado.every((e) => e.usuario_nombre === "Admin de Prueba" && /^\d{4}-\d{2}-\d{2}T/.test(e.fecha) && e.despues.tarifa_sesion_centimos === 6000));
comprobar("Del más antiguo al más reciente", r.cuerpo.entradas.every((e, i) => !i || e.id > r.cuerpo.entradas[i - 1].id));
comprobar("Solo trae las sesiones de ESTE paciente", r.cuerpo.entradas.every((e) => [haceDos, mesPasado, mesHoy, sumarMeses(mesHoy, 2)].includes(e.mes)));
comprobar("Sin sesión: 401", (await pedir(`/api/pacientes/${pac.id}/sesiones/historial`)).estado === 401);
comprobar("Paciente inexistente: 404", (await pedir(`/api/pacientes/999999/sesiones/historial`, { cookie: admin })).estado === 404);
terminar();
