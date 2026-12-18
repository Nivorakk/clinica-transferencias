// Paso 2.4: estados de los pagos (pendiente / revisado / cuadrado con banco) e historial de cada pago.
import { pedir, entrar, sql, comprobar, terminar, sufijo, pngUnico } from "./ayudas.mjs";
const hoy = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Madrid" }).format(new Date());
const mes = hoy.slice(0, 7);
const admin = await entrar("test-admin");
const lectura = await entrar("test-lectura");
const nuevoPaciente = async (n) => (await pedir("/api/pacientes", { metodo: "POST", cookie: admin, datos: { nombre_completo: n, tarifa_sesion_centimos: 6000 } })).cuerpo.paciente;
const p1 = await nuevoPaciente(`Estado Uno Inventado ${sufijo}`);
const p2 = await nuevoPaciente(`Estado Dos Inventado ${sufijo}`);
const base = { paciente_id: p1.id, fecha_pago: hoy, importe_centimos: 5151, concepto: "Sesión inventada" };
const pago = (await pedir("/api/pagos", { metodo: "POST", cookie: admin, datos: base })).cuerpo.pago;
const estado = (e, cookie = admin, id = pago.id) => pedir(`/api/pagos/${id}/estado`, { metodo: "POST", cookie, datos: { estado: e } });
const enBase = () => sql(`SELECT estado FROM pagos WHERE id=${pago.id}`)[0].estado;
const ultimo = () => sql(`SELECT accion, antes_json, despues_json FROM historial_cambios WHERE tabla='pagos' AND registro_id=${pago.id} ORDER BY id DESC LIMIT 1`)[0];
const cuantos = () => sql(`SELECT COUNT(*) n FROM historial_cambios WHERE tabla='pagos' AND registro_id=${pago.id}`)[0].n;

// ── Permisos y validación ──
comprobar("Nace «pendiente»", pago.estado === "pendiente");
comprobar("Lectura NO puede cambiar el estado (403)", (await estado("revisado", lectura)).estado === 403);
comprobar("Sin sesión NO puede cambiar el estado (401)", (await estado("revisado", "")).estado === 401);
comprobar("Estado inventado: 400", (await estado("aprobado")).estado === 400);
comprobar("Estado vacío: 400", (await estado("")).estado === 400);
comprobar("Pago inexistente: 404", (await estado("revisado", admin, 999999)).estado === 404);
comprobar("Tras los intentos rechazados sigue «pendiente» y sin historial nuevo", enBase() === "pendiente" && cuantos() === 1);

// ── Cambiar estado ──
let r = await estado("revisado");
comprobar("Pendiente → revisado: 200", r.estado === 200 && r.cuerpo.estado === "revisado", r.estado);
let h = ultimo();
comprobar("Historial: edición con el estado anterior y el nuevo", h.accion === "edicion" && h.antes_json === '{"estado":"pendiente"}' && h.despues_json === '{"estado":"revisado"}', JSON.stringify(h));
r = await estado("revisado");
comprobar("Poner el mismo estado: sin cambios y sin historial nuevo", r.cuerpo.sin_cambios === true && cuantos() === 2);
r = await estado("cuadrado_banco");
comprobar("Revisado → cuadrado con banco: 200", r.estado === 200 && enBase() === "cuadrado_banco");
const enLista = (await pedir(`/api/pagos?mes=${mes}`, { cookie: lectura })).cuerpo.pagos.find((p) => p.id === pago.id);
comprobar("La lista (también para lectura) muestra el estado", enLista?.estado === "cuadrado_banco");
let fallo = "permitido";
try { sql(`UPDATE pagos SET estado='otro' WHERE id=${pago.id}`); } catch { fallo = "bloqueado"; }
comprobar("La base de datos no admite estados inventados (CHECK)", fallo === "bloqueado");

// ── Editar un pago ya cuadrado ──
const editar = (datos) => pedir(`/api/pagos/${pago.id}`, { metodo: "PUT", cookie: admin, datos });
r = await editar({ ...base, concepto: "Otro concepto inventado" });
comprobar("Cambiar solo el concepto: mantiene «cuadrado con banco»", r.estado === 200 && r.cuerpo.pago.estado === "cuadrado_banco" && !r.cuerpo.estado_reiniciado);
r = await editar({ ...base, concepto: "Otro concepto inventado", importe_centimos: 5252 });
comprobar("Cambiar el importe: vuelve a «pendiente» y lo dice", r.estado === 200 && r.cuerpo.pago.estado === "pendiente" && r.cuerpo.estado_reiniciado === true, JSON.stringify(r.cuerpo));
h = ultimo();
comprobar("Historial: el importe y el estado en la misma entrada", h.accion === "edicion" && JSON.parse(h.antes_json).estado === "cuadrado_banco" && JSON.parse(h.despues_json).estado === "pendiente" && JSON.parse(h.despues_json).importe_centimos === 5252, h.despues_json);
await estado("revisado");
r = await editar({ ...base, concepto: "Otro concepto inventado", importe_centimos: 5252, paciente_id: p2.id });
comprobar("Cambiar de paciente un pago revisado: vuelve a «pendiente»", r.estado === 200 && r.cuerpo.pago.estado === "pendiente" && r.cuerpo.estado_reiniciado === true);
const ultimas = sql(`SELECT accion, despues_json FROM historial_cambios WHERE tabla='pagos' AND registro_id=${pago.id} ORDER BY id DESC LIMIT 2`);
comprobar("Historial: «movimiento» y una edición con el cambio de estado", ultimas.some((x) => x.accion === "movimiento") && ultimas.some((x) => x.accion === "edicion" && JSON.parse(x.despues_json).estado === "pendiente"));

// ── Historial de un pago ──
await pedir(`/api/pagos/${pago.id}/justificante`, { metodo: "PUT", cookie: admin, cuerpo: pngUnico(), cabeceras: { "Content-Type": "application/octet-stream" } });
r = await pedir(`/api/pagos/${pago.id}/historial`, { cookie: lectura });
comprobar("Lectura SÍ puede ver el historial (200)", r.estado === 200, r.estado);
comprobar("No se guarda en caché", r.cabeceras.get("cache-control") === "no-store");
const entradas = r.cuerpo.entradas || [];
comprobar("Incluye todos los cambios, del más antiguo al más reciente", entradas.length === cuantos() && entradas[0].accion === "alta" && entradas.every((e, i) => !i || e.id > entradas[i - 1].id), entradas.length);
comprobar("Cada entrada dice quién y cuándo", entradas.every((e) => e.usuario_nombre === "Admin de Prueba" && /^\d{4}-\d{2}-\d{2}T/.test(e.fecha)));
const texto = JSON.stringify(r.cuerpo);
comprobar("NO expone claves de R2 ni huellas", !texto.includes("justificantes/") && !texto.includes("imagen_ruta") && !texto.includes("imagen_hash"));
comprobar("…pero sí dice que se adjuntó un justificante", entradas.some((e) => e.antes?.justificante === false && e.despues?.justificante === true && e.despues.imagen_tipo === "image/png"));
comprobar("Da los nombres de los pacientes del movimiento", r.cuerpo.pacientes?.[p1.id] === p1.nombre_completo && r.cuerpo.pacientes?.[p2.id] === p2.nombre_completo, JSON.stringify(r.cuerpo.pacientes));
comprobar("Sin sesión: 401", (await pedir(`/api/pagos/${pago.id}/historial`)).estado === 401);
comprobar("Pago inexistente: 404", (await pedir(`/api/pagos/999999/historial`, { cookie: admin })).estado === 404);

// ── Pagos anulados ──
await pedir(`/api/pagos/${pago.id}/anular`, { metodo: "POST", cookie: admin, datos: { motivo: "Prueba inventada de estados" } });
comprobar("Un pago anulado no puede cambiar de estado (409)", (await estado("revisado")).estado === 409 && enBase() === "pendiente");
comprobar("Lectura NO ve el historial de un pago anulado (404)", (await pedir(`/api/pagos/${pago.id}/historial`, { cookie: lectura })).estado === 404);
r = await pedir(`/api/pagos/${pago.id}/historial`, { cookie: admin });
const anulacion = r.cuerpo.entradas?.at(-1);
comprobar("Admin sí: la última entrada es la anulación, con su motivo", r.estado === 200 && anulacion?.accion === "anulacion" && anulacion.despues.motivo_anulacion === "Prueba inventada de estados");
comprobar("…y el nombre de quien lo anuló", Object.values(r.cuerpo.usuarios || {}).includes("Admin de Prueba"));
terminar();
