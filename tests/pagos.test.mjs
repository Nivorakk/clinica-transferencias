// Pagos: permisos, validaciones, alta, lista por mes, edición e historial.
import { pedir, entrar, sql, comprobar, terminar, sufijo } from "./ayudas.mjs";
const hoy = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Madrid" }).format(new Date());
const mes = hoy.slice(0, 7);
const manana = new Date(Date.now() + 36 * 3600e3).toISOString().slice(0, 10);
const admin = await entrar("test-admin");
const lectura = await entrar("test-lectura");
const nuevoPaciente = async (n) => (await pedir("/api/pacientes", { metodo: "POST", cookie: admin, datos: { nombre_completo: n, tarifa_sesion_centimos: 6000 } })).cuerpo.paciente;
const p1 = await nuevoPaciente(`Pago Uno Inventado ${sufijo}`);
const p2 = await nuevoPaciente(`Pago Dos Inventado ${sufijo}`);
const base = { paciente_id: p1.id, fecha_pago: hoy, hora_pago: "10:30", importe_centimos: 6250, pagado_por: "Madre", concepto: "Sesiones de prueba" };

let r = await pedir(`/api/pagos?mes=${mes}`);
comprobar("Sin sesión: 401", r.estado === 401, r.estado);
r = await pedir(`/api/pagos?mes=${mes}`, { cookie: lectura });
comprobar("Lectura puede ver pagos (200)", r.estado === 200, r.estado);
comprobar("La respuesta lleva Cache-Control: no-store", r.cabeceras.get("cache-control") === "no-store");
comprobar("Lectura NO puede crear (403)", (await pedir("/api/pagos", { metodo: "POST", cookie: lectura, datos: base })).estado === 403);

for (const [cambio, desc] of [
  [{ paciente_id: 0 }, "sin paciente"],
  [{ paciente_id: 99999999 }, "paciente inexistente"],
  [{ fecha_pago: "2026-02-30" }, "fecha imposible (30 de febrero)"],
  [{ fecha_pago: "14/12/2026" }, "fecha en formato dd/mm/aaaa"],
  [{ fecha_pago: manana }, "fecha futura"],
  [{ fecha_pago: "1999-12-31" }, "fecha anterior al 2000"],
  [{ hora_pago: "25:00" }, "hora imposible"],
  [{ importe_centimos: 0 }, "importe 0"],
  [{ importe_centimos: -500 }, "importe negativo"],
  [{ importe_centimos: 62.5 }, "importe con decimales"],
  [{ importe_centimos: "6250" }, "importe como texto"],
  [{ concepto: "x".repeat(201) }, "concepto de 201 caracteres"],
]) {
  r = await pedir("/api/pagos", { metodo: "POST", cookie: admin, datos: { ...base, ...cambio } });
  comprobar(`Rechaza ${desc} (400)`, r.estado === 400, `${r.estado} ${r.cuerpo.error}`);
}
comprobar("Mes no válido en la lista: 400", (await pedir(`/api/pagos?mes=2026-13`, { cookie: admin })).estado === 400);

r = await pedir("/api/pagos", { metodo: "POST", cookie: admin, datos: { ...base, hora_pago: "", pagado_por: "  Madre   y  padre " } });
comprobar("Alta correcta (201)", r.estado === 201, `${r.estado} ${r.cuerpo.error}`);
const pago = r.cuerpo.pago;
comprobar("Guarda céntimos enteros y estado pendiente", pago.importe_centimos === 6250 && pago.estado === "pendiente");
comprobar("Hora vacía se guarda como null y espacios normalizados", pago.hora_pago === null && pago.pagado_por === "Madre y padre");
comprobar("Devuelve el nombre del paciente", pago.paciente_nombre === p1.nombre_completo);
const historial = () => sql(`SELECT accion, antes_json, despues_json FROM historial_cambios WHERE tabla='pagos' AND registro_id=${pago.id} ORDER BY id`);
let h = historial();
comprobar("Historial: alta con el valor nuevo", h.length === 1 && h[0].accion === "alta" && JSON.parse(h[0].despues_json).importe_centimos === 6250);
r = await pedir("/api/pagos", { metodo: "POST", cookie: admin, datos: { ...base, importe_centimos: 45000 } });
comprobar("Más de 300 € sin confirmar: 409", r.estado === 409 && r.cuerpo.codigo === "importe_alto", r.estado);

comprobar("El pago aparece en la lista del mes", (await pedir(`/api/pagos?mes=${mes}`, { cookie: admin })).cuerpo.pagos.some((x) => x.id === pago.id));
comprobar("Y no aparece en otro mes", !(await pedir(`/api/pagos?mes=2001-01`, { cookie: admin })).cuerpo.pagos.some((x) => x.id === pago.id));

const editarPago = (datos, cookie = admin) => pedir(`/api/pagos/${pago.id}`, { metodo: "PUT", cookie, datos });
const editado = { ...base, pagado_por: "Madre y padre", hora_pago: "", importe_centimos: 7000 };
comprobar("Lectura NO puede editar (403)", (await editarPago(base, lectura)).estado === 403);
r = await editarPago(editado);
comprobar("Editar importe: 200", r.estado === 200 && r.cuerpo.pago.importe_centimos === 7000, r.estado);
h = historial();
comprobar("Historial: edición con solo el campo cambiado (antes y después)",
  h.length === 2 && h[1].accion === "edicion" && h[1].antes_json === '{"importe_centimos":6250}' && h[1].despues_json === '{"importe_centimos":7000}', JSON.stringify(h[1]));
r = await editarPago(editado);
comprobar("Guardar sin cambios: no añade historial", r.cuerpo.sin_cambios === true && historial().length === 2);
r = await editarPago({ ...editado, paciente_id: p2.id });
comprobar("Mover a otro paciente: 200", r.estado === 200 && r.cuerpo.pago.paciente_id === p2.id, r.estado);
h = historial();
comprobar("Historial: se registra como «movimiento» con paciente anterior y nuevo",
  h.length === 3 && h[2].accion === "movimiento" && JSON.parse(h[2].antes_json).paciente_id === p1.id && JSON.parse(h[2].despues_json).paciente_id === p2.id);
comprobar("Editar pago inexistente: 404", (await pedir(`/api/pagos/999999`, { metodo: "PUT", cookie: admin, datos: base })).estado === 404);

let borrado = "permitido";
try { sql(`DELETE FROM pagos WHERE id=${pago.id}`); } catch { borrado = "bloqueado"; }
comprobar("La base de datos impide borrar pagos (trigger)", borrado === "bloqueado");
terminar();
