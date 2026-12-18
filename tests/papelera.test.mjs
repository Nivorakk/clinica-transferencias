// Papelera: anular con motivo, ver anulados y restaurar. Nada se borra.
import { pedir, entrar, sql, comprobar, terminar, sufijo } from "./ayudas.mjs";
const hoy = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Madrid" }).format(new Date());
const mes = hoy.slice(0, 7);
const admin = await entrar("test-admin");
const lectura = await entrar("test-lectura");
const pac = (await pedir("/api/pacientes", { metodo: "POST", cookie: admin, datos: { nombre_completo: `Papelera Inventada ${sufijo}`, tarifa_sesion_centimos: 6000 } })).cuerpo.paciente;
const crearPago = (extra = {}) => pedir("/api/pagos", { metodo: "POST", cookie: admin, datos: { paciente_id: pac.id, fecha_pago: hoy, importe_centimos: 4321, ...extra } });
const pago = (await crearPago()).cuerpo.pago;
const historial = () => sql(`SELECT accion, antes_json, despues_json FROM historial_cambios WHERE tabla='pagos' AND registro_id=${pago.id} ORDER BY id`);
const anular = (datos, cookie = admin) => pedir(`/api/pagos/${pago.id}/anular`, { metodo: "POST", cookie, datos });
const restaurar = (datos = {}, cookie = admin) => pedir(`/api/pagos/${pago.id}/restaurar`, { metodo: "POST", cookie, datos });
const delMes = async () => (await pedir(`/api/pagos?mes=${mes}`, { cookie: admin })).cuerpo.pagos.filter((p) => p.paciente_id === pac.id);

comprobar("Lectura NO puede anular (403)", (await anular({ motivo: "Prueba de permisos" }, lectura)).estado === 403);
comprobar("Sin sesión NO puede anular (401)", (await anular({ motivo: "Prueba sin sesión" }, "")).estado === 401);
comprobar("Lectura NO puede ver la papelera (403)", (await pedir("/api/papelera", { cookie: lectura })).estado === 403);
comprobar("Sin motivo: 400", (await anular({})).estado === 400);
comprobar("Motivo solo con espacios: 400", (await anular({ motivo: "   " })).estado === 400);
comprobar("Motivo de 301 caracteres: 400", (await anular({ motivo: "x".repeat(301) })).estado === 400);

let r = await anular({ motivo: "  Registrado   dos veces " });
comprobar("Anular con motivo: 200", r.estado === 200, `${r.estado} ${r.cuerpo.error}`);
let fila = sql(`SELECT anulado_en, anulado_por, motivo_anulacion, importe_centimos FROM pagos WHERE id=${pago.id}`)[0];
comprobar("NO se borra: sigue en la base con sus datos", fila && fila.importe_centimos === 4321);
comprobar("Guarda fecha, usuario y motivo (espacios normalizados)", fila.anulado_en && fila.anulado_por && fila.motivo_anulacion === "Registrado dos veces");
let h = historial();
comprobar("Historial: «anulacion» con valor anterior y nuevo", h.at(-1).accion === "anulacion" && JSON.parse(h.at(-1).antes_json).anulado_en === null && JSON.parse(h.at(-1).despues_json).motivo_anulacion === "Registrado dos veces");
comprobar("Ya no sale en la lista del mes (ni cuenta en el total)", (await delMes()).length === 0);
const enPapelera = (await pedir("/api/papelera", { cookie: admin })).cuerpo.pagos?.find((p) => p.id === pago.id);
comprobar("Sale en la papelera con motivo y quién lo anuló", enPapelera?.motivo_anulacion === "Registrado dos veces" && enPapelera?.anulado_por_nombre);
comprobar("Anular dos veces: 409", (await anular({ motivo: "Otra vez" })).estado === 409);
comprobar("…y no deja una segunda entrada en el historial", historial().length === h.length);
r = await pedir(`/api/pagos/${pago.id}`, { metodo: "PUT", cookie: admin, datos: { paciente_id: pac.id, fecha_pago: hoy, importe_centimos: 1000 } });
comprobar("Un pago anulado no se puede editar (409)", r.estado === 409, r.estado);

const gemelo = (await crearPago()).cuerpo.pago;
comprobar("Con el original anulado, registrar uno igual NO avisa de duplicado", Boolean(gemelo));
comprobar("Lectura NO puede restaurar (403)", (await restaurar({}, lectura)).estado === 403);
r = await restaurar();
comprobar("Restaurar si ya hay otro igual activo: 409 posible_duplicado", r.estado === 409 && r.cuerpo.codigo === "posible_duplicado", r.estado);
comprobar("Restaurar confirmado: 200", (await restaurar({ confirmar_duplicado: true })).estado === 200);
fila = sql(`SELECT anulado_en, anulado_por, motivo_anulacion FROM pagos WHERE id=${pago.id}`)[0];
comprobar("Restaurado: sin datos de anulación", fila.anulado_en === null && fila.anulado_por === null && fila.motivo_anulacion === null);
h = historial();
comprobar("Historial: «restauracion» guarda el motivo que tenía", h.at(-1).accion === "restauracion" && JSON.parse(h.at(-1).antes_json).motivo_anulacion === "Registrado dos veces");
comprobar("Vuelve a salir en la lista del mes", (await delMes()).some((p) => p.id === pago.id));
comprobar("Restaurar uno que no está en la papelera: 409", (await restaurar()).estado === 409);
comprobar("Anular un pago inexistente: 404", (await pedir(`/api/pagos/999999/anular`, { metodo: "POST", cookie: admin, datos: { motivo: "No existe" } })).estado === 404);

let borrado = "permitido";
try { sql(`DELETE FROM pagos WHERE id=${pago.id}`); } catch { borrado = "bloqueado"; }
comprobar("La base de datos sigue impidiendo borrar pagos", borrado === "bloqueado");
terminar();
