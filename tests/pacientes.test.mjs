// Pacientes: permisos, validaciones, alta, edición, importes altos y aviso de nombre repetido.
import { pedir, entrar, sql, comprobar, terminar, sufijo } from "./ayudas.mjs";
const admin = await entrar("test-admin");
const lectura = await entrar("test-lectura");
const nombre = `Paciente Inventado ${sufijo}`;
const crear = (datos) => pedir("/api/pacientes", { metodo: "POST", cookie: admin, datos });

let r = await pedir("/api/pacientes");
comprobar("Sin sesión: listar da 401", r.estado === 401, r.estado);
r = await pedir("/api/pacientes", { cookie: lectura });
comprobar("Rol lectura SÍ puede ver la lista (200)", r.estado === 200, r.estado);
comprobar("La lista no se guarda en caché", r.cabeceras.get("cache-control") === "no-store");
r = await pedir("/api/pacientes", { metodo: "POST", cookie: lectura, datos: { nombre_completo: "X", tarifa_sesion_centimos: 100 } });
comprobar("Rol lectura NO puede crear (403)", r.estado === 403, r.estado);

for (const [datos, desc] of [
  [{ nombre_completo: "", tarifa_sesion_centimos: 6000 }, "nombre vacío"],
  [{ nombre_completo: "   ", tarifa_sesion_centimos: 6000 }, "nombre solo espacios"],
  [{ nombre_completo: "A", tarifa_sesion_centimos: 60.5 }, "tarifa con decimales (no céntimos)"],
  [{ nombre_completo: "A", tarifa_sesion_centimos: "6000" }, "tarifa como texto"],
  [{ nombre_completo: "A", tarifa_sesion_centimos: -100 }, "tarifa negativa"],
  [{ nombre_completo: "A", tarifa_sesion_centimos: 100000001 }, "tarifa desorbitada"],
  [{ nombre_completo: "A".repeat(151), tarifa_sesion_centimos: 6000 }, "nombre de 151 caracteres"],
]) {
  r = await crear(datos);
  comprobar(`Rechaza ${desc} (400)`, r.estado === 400, `${r.estado} ${r.cuerpo.error || ""}`);
}

r = await crear({ nombre_completo: `  ${nombre}  `, tarifa_sesion_centimos: 6000, pagadores_habituales: "Madre" });
comprobar("Alta correcta da 201", r.estado === 201, r.estado);
const p = r.cuerpo.paciente;
comprobar("Guarda el nombre sin espacios sobrantes", p?.nombre_completo === nombre, p?.nombre_completo);
comprobar("Guarda la tarifa en céntimos (6000) y nace activo", p?.tarifa_sesion_centimos === 6000 && p?.activo === true);

const editar = (id, datos, cookie = admin) => pedir(`/api/pacientes/${id}`, { metodo: "PUT", cookie, datos });
const datosP = (extra = {}) => ({ nombre_completo: nombre, tarifa_sesion_centimos: 6500, pagadores_habituales: "Madre, pareja", activo: true, ...extra });
r = await editar(p.id, datosP({ tarifa_sesion_centimos: 1 }), lectura);
comprobar("Rol lectura NO puede editar (403)", r.estado === 403, r.estado);
r = await editar(p.id, datosP());
comprobar("Editar tarifa y pagadores da 200", r.estado === 200 && r.cuerpo.paciente.tarifa_sesion_centimos === 6500, r.estado);
r = await editar(p.id, datosP());
comprobar("Guardar sin cambios no da error ni crea historial", r.estado === 200 && r.cuerpo.sin_cambios === true);
r = await editar(p.id, datosP({ activo: false }));
comprobar("Marcar como inactivo da 200", r.estado === 200 && r.cuerpo.paciente.activo === false, r.estado);
r = await editar(p.id, { nombre_completo: nombre, tarifa_sesion_centimos: 6500 });
comprobar("Editar sin indicar «activo» da 400", r.estado === 400, r.estado);
comprobar("Editar un paciente inexistente da 404", (await editar(999999, datosP({ nombre_completo: "X" }))).estado === 404);
comprobar("Id no numérico da 400", (await editar("abc", datosP({ nombre_completo: "X" }))).estado === 400);
comprobar("No existe forma de borrar (DELETE da 405)", (await pedir(`/api/pacientes/${p.id}`, { metodo: "DELETE", cookie: admin })).estado === 405);
r = await pedir("/api/pacientes", { cookie: lectura });
comprobar("El paciente inactivo sigue en la lista", r.cuerpo.pacientes.find((x) => x.id === p.id)?.activo === false);

// ── Tarifas de más de 150 € por sesión ──
r = await crear({ nombre_completo: `Tarifa Justa ${sufijo}`, tarifa_sesion_centimos: 15000 });
comprobar("150,00 € justos: se guarda sin confirmar", r.estado === 201, r.estado);
r = await crear({ nombre_completo: `Tarifa Alta ${sufijo}`, tarifa_sesion_centimos: 15001 });
comprobar("150,01 € sin confirmar: 409 importe_alto con el umbral de 150 €", r.estado === 409 && r.cuerpo.codigo === "importe_alto" && r.cuerpo.umbral_centimos === 15000 && /150 €/.test(r.cuerpo.error), JSON.stringify(r.cuerpo));
r = await crear({ nombre_completo: `Tarifa Alta ${sufijo}`, tarifa_sesion_centimos: 20000 });
comprobar("200 € (menos de 300 € pero más de 150 €) también pide confirmar", r.estado === 409, r.estado);
const justa = sql(`SELECT id FROM pacientes WHERE nombre_completo = 'Tarifa Justa ${sufijo}'`)[0];
const datosJusta = (tarifa, extra = {}) => ({ nombre_completo: `Tarifa Justa ${sufijo}`, tarifa_sesion_centimos: tarifa, pagadores_habituales: "", activo: true, ...extra });
comprobar("Editar de 150 € a 160 € sin confirmar: 409", (await editar(justa.id, datosJusta(16000))).estado === 409);
comprobar("…confirmado: 200", (await editar(justa.id, datosJusta(16000, { confirmar_importe_alto: true }))).estado === 200);
const hoyPago = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Madrid" }).format(new Date());
r = await pedir("/api/pagos", { metodo: "POST", cookie: admin, datos: { paciente_id: justa.id, fecha_pago: hoyPago, importe_centimos: 20000 } });
comprobar("Un PAGO de 200 € no pide confirmar (los pagos siguen con su umbral de 300 €)", r.estado === 201, `${r.estado} ${r.cuerpo.codigo}`);
r = await crear({ nombre_completo: `Tarifa Alta ${sufijo}`, tarifa_sesion_centimos: 625000, confirmar_importe_alto: "true" });
comprobar("Confirmación como texto \"true\" no vale: 409", r.estado === 409, r.estado);
r = await crear({ nombre_completo: `Tarifa Alta ${sufijo}`, tarifa_sesion_centimos: 625000, confirmar_importe_alto: true });
comprobar("6.250,00 € confirmado: se guarda", r.estado === 201, r.estado);
const alto = r.cuerpo.paciente;
const datosAlto = (tarifa, extra = {}) => ({ nombre_completo: alto.nombre_completo, tarifa_sesion_centimos: tarifa, pagadores_habituales: "", activo: true, ...extra });
comprobar("Editar otro campo sin tocar el importe alto: no vuelve a preguntar", (await editar(alto.id, datosAlto(625000, { pagadores_habituales: "Empresa" }))).estado === 200);
comprobar("Cambiar a otro importe alto sin confirmar: 409", (await editar(alto.id, datosAlto(625001))).estado === 409);
comprobar("Cambiar a otro importe alto confirmado: 200", (await editar(alto.id, datosAlto(625001, { confirmar_importe_alto: true }))).estado === 200);
comprobar("Bajar a 60 €: no hace falta confirmar", (await editar(alto.id, datosAlto(6000))).estado === 200);

// ── Nombre repetido ──
const original = (await crear({ nombre_completo: `José Pérez Inventado ${sufijo}`, tarifa_sesion_centimos: 6000 })).cuerpo.paciente;
const cuantos = () => sql(`SELECT COUNT(*) n FROM pacientes WHERE nombre_completo LIKE '%Inventado ${sufijo}' AND nombre_completo LIKE 'Jos%'`)[0].n;
r = await crear({ nombre_completo: `  jose   perez inventado ${sufijo.toUpperCase()} `, tarifa_sesion_centimos: 5000 });
comprobar("Mismo nombre (sin tildes, en minúsculas y con espacios de más): 409 nombre_repetido", r.estado === 409 && r.cuerpo.codigo === "nombre_repetido", `${r.estado} ${r.cuerpo.codigo}`);
comprobar("…con el aviso «¿es otra persona?» y el paciente que ya existe", /otra persona/.test(r.cuerpo.error) && r.cuerpo.pacientes?.[0]?.id === original.id);
comprobar("…con sus datos para reconocerlo (tarifa y si está activo)", r.cuerpo.pacientes?.[0]?.tarifa_sesion_centimos === 6000 && r.cuerpo.pacientes[0].activo === true, JSON.stringify(r.cuerpo.pacientes?.[0]));
comprobar("…y NO se ha guardado", cuantos() === 1, cuantos());
r = await crear({ nombre_completo: `José Pérez Inventado ${sufijo}`, tarifa_sesion_centimos: 5000, confirmar_nombre_repetido: "sí" });
comprobar("Confirmación que no es true: sigue dando 409", r.estado === 409, r.estado);
r = await crear({ nombre_completo: `José Pérez Inventado ${sufijo}`, tarifa_sesion_centimos: 5000, confirmar_nombre_repetido: true });
comprobar("Confirmado que es otra persona: se guarda (201)", r.estado === 201 && cuantos() === 2, r.estado);
const homonimo = r.cuerpo.paciente;
const datosH = (extra = {}) => ({ nombre_completo: homonimo.nombre_completo, tarifa_sesion_centimos: 5000, pagadores_habituales: "", activo: true, ...extra });
comprobar("Editar otra cosa del homónimo: no vuelve a preguntar", (await editar(homonimo.id, datosH({ tarifa_sesion_centimos: 5500 }))).estado === 200);
const otro = (await crear({ nombre_completo: `Otra Persona Inventada ${sufijo}`, tarifa_sesion_centimos: 6000 })).cuerpo.paciente;
const datosO = (extra = {}) => ({ nombre_completo: `JOSÉ PÉREZ INVENTADO ${sufijo}`, tarifa_sesion_centimos: 6000, pagadores_habituales: "", activo: true, ...extra });
r = await editar(otro.id, datosO());
comprobar("Editar el nombre para que coincida con otro: 409 nombre_repetido", r.estado === 409 && r.cuerpo.codigo === "nombre_repetido", r.estado);
comprobar("…y el nombre no ha cambiado", sql(`SELECT nombre_completo FROM pacientes WHERE id=${otro.id}`)[0].nombre_completo === otro.nombre_completo);
comprobar("Confirmado: se guarda", (await editar(otro.id, datosO({ confirmar_nombre_repetido: true }))).estado === 200);
comprobar("Cambiar solo mayúsculas del propio nombre no avisa", (await editar(original.id, { nombre_completo: original.nombre_completo.toUpperCase(), tarifa_sesion_centimos: 6000, pagadores_habituales: "", activo: true })).estado === 200);
terminar();
