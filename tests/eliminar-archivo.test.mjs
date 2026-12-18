// "Eliminar archivo del justificante": borra el archivo actual y TODAS las versiones anteriores de ese pago
// en R2, deja una entrada en el historial por cada archivo borrado, y el pago se conserva.
import { pedir, entrar, sql, r2Existe, comprobar, terminar, sufijo, pngUnico, pdfUnico } from "./ayudas.mjs";
const hoy = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Madrid" }).format(new Date());
const admin = await entrar("test-admin");
const lectura = await entrar("test-lectura");
const pac = (await pedir("/api/pacientes", { metodo: "POST", cookie: admin, datos: { nombre_completo: `Eliminar Archivo Inventado ${sufijo}`, tarifa_sesion_centimos: 6000 } })).cuerpo.paciente;
const nuevoPago = async (importe) => (await pedir("/api/pagos", { metodo: "POST", cookie: admin, datos: { paciente_id: pac.id, fecha_pago: hoy, importe_centimos: importe } })).cuerpo.pago;
const subir = (id, bytes) => pedir(`/api/pagos/${id}/justificante`, { metodo: "PUT", cookie: admin, cuerpo: bytes, cabeceras: { "Content-Type": "application/octet-stream" } });
const eliminar = (id, datos, cookie = admin) => pedir(`/api/pagos/${id}/justificante/eliminar`, { metodo: "POST", cookie, datos });
const ruta = (id) => sql(`SELECT imagen_ruta FROM pagos WHERE id=${id}`)[0].imagen_ruta;
const borrados = (id) =>
  sql(`SELECT antes_json, despues_json FROM historial_cambios WHERE tabla='pagos' AND registro_id=${id} AND json_extract(despues_json,'$.justificante_eliminado') = 1 ORDER BY id`)
    .map((h) => ({ antes: JSON.parse(h.antes_json), despues: JSON.parse(h.despues_json) }));

// ── Un pago con tres versiones: dos sustituidas y la actual ──
const pago = await nuevoPago(1111);
let r = await eliminar(pago.id, { motivo: "Sin archivo todavía" });
comprobar("Pago sin ningún archivo: 409", r.estado === 409, r.estado);
await subir(pago.id, pngUnico());
const v1 = ruta(pago.id);
await subir(pago.id, pdfUnico());
const v2 = ruta(pago.id);
await subir(pago.id, pngUnico());
const v3 = ruta(pago.id);
comprobar("Hay tres versiones distintas guardadas en R2", new Set([v1, v2, v3]).size === 3 && [v1, v2, v3].every(r2Existe));

comprobar("Lectura NO puede eliminar (403)", (await eliminar(pago.id, { motivo: "Documento de otro paciente" }, lectura)).estado === 403);
comprobar("Sin sesión NO puede eliminar (401)", (await eliminar(pago.id, { motivo: "Documento de otro paciente" }, "")).estado === 401);
comprobar("Sin motivo: 400", (await eliminar(pago.id, {})).estado === 400);
comprobar("Motivo vacío: 400", (await eliminar(pago.id, { motivo: "  " })).estado === 400);
comprobar("Motivo de 301 caracteres: 400", (await eliminar(pago.id, { motivo: "x".repeat(301) })).estado === 400);
comprobar("Pago inexistente: 404", (await eliminar(999999, { motivo: "No existe" })).estado === 404);
comprobar("Tras los intentos rechazados, los tres archivos siguen en R2", [v1, v2, v3].every(r2Existe));

r = await eliminar(pago.id, { motivo: " Documento   de otro paciente adjuntado por error " });
comprobar("Eliminar con motivo: 200", r.estado === 200, `${r.estado} ${r.cuerpo.error}`);
comprobar("Dice cuántos archivos ha borrado (3)", r.cuerpo.archivos_eliminados === 3, r.cuerpo.archivos_eliminados);
comprobar("El archivo actual ya no está en R2", !r2Existe(v3));
comprobar("Las dos versiones anteriores tampoco", !r2Existe(v1) && !r2Existe(v2));
const fila = sql(`SELECT importe_centimos, imagen_ruta, imagen_hash, imagen_tipo, anulado_en FROM pagos WHERE id=${pago.id}`)[0];
comprobar("El PAGO se conserva (con su importe)", fila?.importe_centimos === 1111 && fila.anulado_en === null);
comprobar("El pago ya no apunta a ningún archivo", fila.imagen_ruta === null && fila.imagen_hash === null && fila.imagen_tipo === null);
comprobar("Ver justificante ahora: 404", (await pedir(`/api/pagos/${pago.id}/justificante`, { cookie: admin })).estado === 404);

let b = borrados(pago.id);
const motivo = "Documento de otro paciente adjuntado por error";
comprobar("Historial: una entrada por cada archivo borrado (3)", b.length === 3, b.length);
comprobar("…la del archivo actual, con su clave, huella y tipo", b.some((x) => x.antes.imagen_ruta === v3 && x.antes.imagen_hash && x.despues.imagen_ruta === null));
comprobar("…y una por cada versión anterior", [v1, v2].every((v) => b.some((x) => x.antes.archivo_anterior === v && x.despues.archivo_anterior === null)));
comprobar("…todas con el motivo (espacios normalizados)", b.every((x) => x.despues.motivo === motivo));
comprobar("…y con el usuario que lo hizo", sql(`SELECT COUNT(DISTINCT usuario_id) n FROM historial_cambios WHERE tabla='pagos' AND registro_id=${pago.id} AND json_extract(despues_json,'$.justificante_eliminado') = 1 AND usuario_id = (SELECT id FROM usuarios WHERE usuario='test-admin')`)[0].n === 1);
r = await eliminar(pago.id, { motivo: "Otra vez" });
comprobar("Eliminar dos veces: 409 y sin entradas nuevas en el historial", r.estado === 409 && borrados(pago.id).length === 3, r.estado);

// ── Subir uno nuevo después: al eliminar otra vez solo se borra ese (los otros ya no existen) ──
await subir(pago.id, pngUnico());
const v4 = ruta(pago.id);
r = await eliminar(pago.id, { motivo: "Segundo error" });
comprobar("Con un archivo nuevo, eliminar borra solo ese (1)", r.estado === 200 && r.cuerpo.archivos_eliminados === 1 && !r2Existe(v4), JSON.stringify(r.cuerpo));
comprobar("Historial: ahora hay 4 archivos borrados apuntados", borrados(pago.id).length === 4);

// ── Solo versiones anteriores (sin archivo actual) también se pueden eliminar ──
const pagoB = await nuevoPago(2222);
await subir(pagoB.id, pngUnico());
const antiguo = ruta(pagoB.id);
await subir(pagoB.id, pngUnico());
sql(`UPDATE pagos SET imagen_ruta = NULL, imagen_hash = NULL, imagen_tipo = NULL WHERE id=${pagoB.id}`); // como si se hubiera quitado antes
r = await eliminar(pagoB.id, { motivo: "Quedaban versiones antiguas" });
comprobar("Sin archivo actual pero con versiones anteriores: las borra (200)", r.estado === 200 && !r2Existe(antiguo), r.estado);

// ── No toca los archivos de OTROS pagos ──
const pagoC = await nuevoPago(3333);
await subir(pagoC.id, pngUnico());
const deOtro = ruta(pagoC.id);
const pagoD = await nuevoPago(4444);
await subir(pagoD.id, pngUnico());
await eliminar(pagoD.id, { motivo: "Solo este pago" });
comprobar("El archivo de otro pago sigue en R2 y se puede ver", r2Existe(deOtro) && (await pedir(`/api/pagos/${pagoC.id}/justificante`, { cookie: admin })).estado === 200);

// ── También en un pago anulado (el error puede estar en la papelera) ──
await subir(pagoC.id, pdfUnico());
await pedir(`/api/pagos/${pagoC.id}/anular`, { metodo: "POST", cookie: admin, datos: { motivo: "Prueba inventada" } });
r = await eliminar(pagoC.id, { motivo: "Documento equivocado en un pago anulado" });
comprobar("Pago anulado: borra el actual y el anterior (2)", r.estado === 200 && r.cuerpo.archivos_eliminados === 2 && !r2Existe(deOtro), JSON.stringify(r.cuerpo));
comprobar("El pago anulado sigue en la papelera", sql(`SELECT anulado_en FROM pagos WHERE id=${pagoC.id}`)[0].anulado_en !== null);

let borrado = "permitido";
try { sql(`DELETE FROM pagos WHERE id=${pago.id}`); } catch { borrado = "bloqueado"; }
comprobar("La regla se mantiene: la base de datos sigue impidiendo borrar pagos", borrado === "bloqueado");
terminar();
