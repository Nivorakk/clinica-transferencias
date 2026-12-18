// Justificantes: subida (tipo y tamaño), ver, duplicados, sustituir y archivos dañados.
import { createHash, randomUUID } from "node:crypto";
import { pedir, entrar, sql, r2Guardar, comprobar, terminar, sufijo, con, pngUnico, pngTruncado, pdfUnico, pdfSinFinal, jpgUnico } from "./ayudas.mjs";
const huella = (b) => createHash("sha256").update(b).digest("hex");
const PNG = pngUnico();
const PDF = pdfUnico();
const EXE = con([0x4d, 0x5a]);
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');

const hoy = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Madrid" }).format(new Date());
const admin = await entrar("test-admin");
const lectura = await entrar("test-lectura");
const pac = (await pedir("/api/pacientes", { metodo: "POST", cookie: admin, datos: { nombre_completo: `Justificante Inventado ${sufijo}`, tarifa_sesion_centimos: 6000 } })).cuerpo.paciente;
const nuevoPago = (extra = {}) => pedir("/api/pagos", { metodo: "POST", cookie: admin, datos: { paciente_id: pac.id, fecha_pago: hoy, importe_centimos: 6000, ...extra } });

// ── Duplicados de pago ──
let r = await nuevoPago();
comprobar("Primer pago: 201", r.estado === 201, r.estado);
const pago1 = r.cuerpo.pago;
r = await nuevoPago();
comprobar("Mismo paciente, importe y fecha: 409 posible_duplicado", r.estado === 409 && r.cuerpo.codigo === "posible_duplicado", r.estado);
comprobar("Y dice cuál es el pago parecido", r.cuerpo.duplicados?.[0]?.id === pago1.id);
r = await nuevoPago({ confirmar_duplicado: true });
comprobar("Confirmado: se registra (201)", r.estado === 201, r.estado);
const pago2 = r.cuerpo.pago;
r = await nuevoPago({ importe_centimos: 6500 });
comprobar("Otro importe: no es duplicado (201)", r.estado === 201, r.estado);
const pago3 = r.cuerpo.pago;
r = await pedir(`/api/pagos/${pago3.id}`, { metodo: "PUT", cookie: admin, datos: { paciente_id: pac.id, fecha_pago: hoy, importe_centimos: 6000 } });
comprobar("Editar para dejarlo igual que otro: 409", r.estado === 409 && r.cuerpo.codigo === "posible_duplicado", r.estado);
r = await pedir(`/api/pagos/${pago1.id}`, { metodo: "PUT", cookie: admin, datos: { paciente_id: pac.id, fecha_pago: hoy, importe_centimos: 6000, concepto: "Cambio de concepto" } });
comprobar("Editar solo el concepto de un pago repetido: no vuelve a preguntar (200)", r.estado === 200, r.estado);

// ── Subida ──
const subir = (id, bytes, { cookie = admin, cabeceras = {} } = {}) =>
  pedir(`/api/pagos/${id}/justificante`, { metodo: "PUT", cookie, cuerpo: bytes, cabeceras: { "Content-Type": "application/octet-stream", ...cabeceras } });
comprobar("Lectura NO puede subir (403)", (await subir(pago1.id, PNG, { cookie: lectura })).estado === 403);
comprobar("Sin sesión NO puede subir (401)", (await subir(pago1.id, PNG, { cookie: "" })).estado === 401);
comprobar("Un .exe que dice ser PNG: rechazado (415)", (await subir(pago1.id, EXE, { cabeceras: { "Content-Type": "image/png" } })).estado === 415);
comprobar("SVG (puede llevar scripts): rechazado (415)", (await subir(pago1.id, SVG)).estado === 415);
comprobar("PDF con cabecera pero sin final (dañado): 422", (await subir(pago1.id, pdfSinFinal())).estado === 422);
comprobar("PNG cortado a medias: 422", (await subir(pago1.id, pngTruncado())).estado === 422);
comprobar("Archivo vacío: 400", (await subir(pago1.id, new Uint8Array(0))).estado === 400);
comprobar("Más de 10 MB: 413", (await subir(pago1.id, con([0xff, 0xd8, 0xff], 10 * 1024 * 1024 + 1))).estado === 413);
comprobar("Pago inexistente: 404", (await subir(999999, PNG)).estado === 404);
r = await subir(pago1.id, PNG);
comprobar("PNG correcto: 200 y tipo detectado", r.estado === 200 && r.cuerpo.tipo === "image/png", `${r.estado} ${JSON.stringify(r.cuerpo)}`);

let fila = sql(`SELECT imagen_ruta, imagen_hash, imagen_tipo FROM pagos WHERE id=${pago1.id}`)[0];
comprobar("Clave en R2 = UUID aleatorio, sin nombres", /^justificantes\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(fila.imagen_ruta), fila.imagen_ruta);
comprobar("Huella SHA-256 guardada", fila.imagen_hash === huella(PNG));
let h = sql(`SELECT accion, antes_json, despues_json FROM historial_cambios WHERE tabla='pagos' AND registro_id=${pago1.id} ORDER BY id DESC LIMIT 1`)[0];
comprobar("Historial: edición con justificante anterior (ninguno) y nuevo", h.accion === "edicion" && JSON.parse(h.antes_json).imagen_ruta === null && JSON.parse(h.despues_json).imagen_ruta === fila.imagen_ruta);

// ── Ver ──
r = await pedir(`/api/pagos/${pago1.id}/justificante`, { cookie: lectura });
comprobar("Lectura SÍ puede verlo (200)", r.estado === 200, r.estado);
comprobar("Llega el mismo archivo, byte a byte", r.bytes && huella(r.bytes) === huella(PNG));
comprobar("Content-Type image/png", r.cabeceras.get("content-type") === "image/png");
comprobar("Cache-Control: private, no-store", r.cabeceras.get("cache-control") === "private, no-store");
comprobar("nosniff", r.cabeceras.get("x-content-type-options") === "nosniff");
comprobar("Nombre de descarga sin datos del paciente", r.cabeceras.get("content-disposition") === `inline; filename="justificante-${pago1.id}.png"`, r.cabeceras.get("content-disposition"));
comprobar("Sin sesión NO se puede ver (401)", (await pedir(`/api/pagos/${pago1.id}/justificante`)).estado === 401);
comprobar("Pago sin justificante: 404", (await pedir(`/api/pagos/${pago3.id}/justificante`, { cookie: admin })).estado === 404);

// ── Justificante repetido ──
r = await pedir("/api/justificantes/comprobar", { metodo: "POST", cookie: admin, datos: { huella: huella(PNG) } });
comprobar("Comprobar huella: encuentra el pago que ya lo tiene", r.estado === 200 && r.cuerpo.duplicados.some((d) => d.id === pago1.id));
r = await pedir("/api/justificantes/comprobar", { metodo: "POST", cookie: admin, datos: { huella: huella(PNG), pago_id: pago1.id } });
comprobar("…pero no se cuenta a sí mismo", r.cuerpo.duplicados.length === 0);
comprobar("Huella mal formada: 400", (await pedir("/api/justificantes/comprobar", { metodo: "POST", cookie: admin, datos: { huella: "no-es-una-huella" } })).estado === 400);
r = await subir(pago2.id, PNG);
comprobar("Subir el mismo archivo a otro pago: 409 justificante_duplicado", r.estado === 409 && r.cuerpo.codigo === "justificante_duplicado" && r.cuerpo.duplicados[0].id === pago1.id, r.estado);
comprobar("Confirmado: se guarda (200)", (await subir(pago2.id, PNG, { cabeceras: { "X-Confirmar-Duplicado": "1" } })).estado === 200);

// ── Sustituir: el anterior no se borra ──
const rutaAnterior = fila.imagen_ruta;
r = await subir(pago1.id, PDF);
comprobar("Sustituir por un PDF: 200", r.estado === 200 && r.cuerpo.tipo === "application/pdf", r.estado);
fila = sql(`SELECT imagen_ruta FROM pagos WHERE id=${pago1.id}`)[0];
h = sql(`SELECT antes_json, despues_json FROM historial_cambios WHERE tabla='pagos' AND registro_id=${pago1.id} ORDER BY id DESC LIMIT 1`)[0];
comprobar("Historial guarda el justificante anterior y el nuevo", JSON.parse(h.antes_json).imagen_ruta === rutaAnterior && JSON.parse(h.despues_json).imagen_ruta === fila.imagen_ruta);
r = await pedir(`/api/pagos/${pago1.id}/justificante`, { cookie: admin });
comprobar("Ahora se sirve el PDF", r.cabeceras.get("content-type") === "application/pdf" && huella(r.bytes) === huella(PDF));
comprobar("Subir otra vez el mismo archivo: sin cambios", (await subir(pago1.id, PDF)).cuerpo.sin_cambios === true);
r = await subir(pago3.id, jpgUnico());
comprobar("JPEG correcto: 200", r.estado === 200 && r.cuerpo.tipo === "image/jpeg", r.estado);

// ── La lista indica si tiene justificante y de qué tipo ──
const enLista = (await pedir(`/api/pagos?mes=${hoy.slice(0, 7)}`, { cookie: lectura })).cuerpo.pagos.find((p) => p.id === pago1.id);
comprobar("La lista dice que tiene justificante PDF", enLista.tiene_justificante === true && enLista.justificante_tipo === "application/pdf");
comprobar("La lista NO expone la clave de R2 ni la huella", !("imagen_ruta" in enLista) && !("imagen_hash" in enLista));

// ── Un justificante dañado guardado antes de que existiera la comprobación ──
// Se simula guardando directamente en el R2 de pruebas un "PDF" con solo la cabecera.
const danado = (await nuevoPago({ importe_centimos: 1234 })).cuerpo.pago;
const claveDanada = `justificantes/${randomUUID()}`;
r2Guardar(claveDanada, pdfSinFinal());
sql(`UPDATE pagos SET imagen_ruta='${claveDanada}', imagen_tipo='application/pdf' WHERE id=${danado.id}`);
r = await pedir(`/api/pagos/${danado.id}/justificante`, { cookie: admin, cabeceras: { "Sec-Fetch-Dest": "document", Accept: "text/html" } });
const html = r.bytes ? Buffer.from(r.bytes).toString("utf8") : "";
comprobar("Abrir en pestaña un PDF dañado: página de aviso en vez de PDF roto", r.cabeceras.get("content-type")?.startsWith("text/html") && html.includes("No se puede mostrar el justificante"), `${r.estado} ${r.cabeceras.get("content-type")}`);
comprobar("Esa página no lleva scripts ni se guarda en caché", !html.includes("<script") && r.cabeceras.get("cache-control") === "private, no-store");
r = await pedir(`/api/pagos/${danado.id}/justificante`, { cookie: admin, cabeceras: { "Sec-Fetch-Dest": "image" } });
comprobar("Pedido como imagen: 404 (el visor muestra su propio aviso)", r.estado === 404 && r.cuerpo?.error, r.estado);
terminar();
