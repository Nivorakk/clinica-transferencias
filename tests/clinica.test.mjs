// Fase 4, paso 4.2: datos de la clínica. Datos inventados (no son los reales de la clínica).
import { pedir, entrar, sql, comprobar, terminar } from "./ayudas.mjs";
const admin = await entrar("test-admin");
const lectura = await entrar("test-lectura");
const guardar = (datos, cookie = admin) => pedir("/api/clinica", { metodo: "PUT", cookie, datos });
const historial = () => sql("SELECT accion, antes_json, despues_json FROM historial_cambios WHERE tabla = 'clinica' ORDER BY id");

// ── Antes de escribirlos ──
let r = await pedir("/api/clinica", { cookie: lectura });
comprobar("Lectura SÍ puede verlos (200, sin caché): todavía vacíos (null)", r.estado === 200 && r.cuerpo.clinica === null && r.cabeceras.get("cache-control") === "no-store", JSON.stringify(r.cuerpo));
comprobar("Sin sesión: 401", (await pedir("/api/clinica")).estado === 401);

// ── Permisos ──
comprobar("Lectura NO puede guardarlos (403)", (await guardar({ nombre: "Clínica Inventada" }, lectura)).estado === 403);
comprobar("Sin sesión no se pueden guardar (401)", (await guardar({ nombre: "Clínica Inventada" }, "")).estado === 401);
comprobar("Lectura NO ve el historial (403)", (await pedir("/api/clinica/historial", { cookie: lectura })).estado === 403);

// ── Validaciones ──
for (const [datos, desc] of [
  [{}, "sin nombre"],
  [{ nombre: "   " }, "nombre en blanco"],
  [{ nombre: "x".repeat(121) }, "nombre de más de 120 caracteres"],
  [{ nombre: 5 }, "nombre que no es texto"],
  [{ nombre: "Clínica Inventada", nif: "B 123" }, "NIF con espacios"],
  [{ nombre: "Clínica Inventada", telefono: "llamar por la tarde" }, "teléfono con letras"],
  [{ nombre: "Clínica Inventada", correo: "correo-sin-arroba" }, "correo sin @"],
  [{ nombre: "Clínica Inventada", direccion: "a\nb\nc\nd" }, "dirección de 4 líneas"],
  [{ nombre: "Clínica Inventada", registro_sanitario: "x".repeat(61) }, "registro sanitario demasiado largo"],
]) {
  r = await guardar(datos);
  comprobar(`Rechaza ${desc} (400)`, r.estado === 400, `${r.estado} ${r.cuerpo.error}`);
}
comprobar("Tras los rechazos no hay nada guardado", sql("SELECT COUNT(*) n FROM clinica")[0].n === 0);

// ── Alta: solo el nombre (los opcionales quedan vacíos) ──
r = await guardar({ nombre: "  Clínica   Inventada  " });
comprobar("Solo con el nombre: 201, espacios de más fuera y opcionales vacíos",
  r.estado === 201 && r.cuerpo.clinica.nombre === "Clínica Inventada" && r.cuerpo.clinica.nif === "" && r.cuerpo.clinica.correo === "", JSON.stringify(r.cuerpo));
let h = historial();
comprobar("Historial: «alta» con todos los datos", h.length === 1 && h[0].accion === "alta" && JSON.parse(h[0].despues_json).nombre === "Clínica Inventada");

// ── Edición ──
const completos = {
  nombre: "Clínica Inventada",
  nif: "b00000000",
  direccion: "  Calle Ficticia, 1  \n\n 03000 Ciudad Inventada ",
  telefono: "+34 600 000 000",
  correo: "contacto@ejemplo.invalid",
  registro_sanitario: "RS-0000",
};
r = await guardar(completos);
comprobar("Completar los opcionales: 200", r.estado === 200, r.estado);
comprobar("NIF en mayúsculas y dirección con 2 líneas limpias",
  r.cuerpo.clinica.nif === "B00000000" && r.cuerpo.clinica.direccion === "Calle Ficticia, 1\n03000 Ciudad Inventada", JSON.stringify(r.cuerpo.clinica));
h = historial().at(-1);
comprobar("Historial: «edicion» solo con los campos que cambian (antes vacíos)",
  h.accion === "edicion" && JSON.parse(h.antes_json).nif === "" && JSON.parse(h.despues_json).nif === "B00000000" && !("nombre" in JSON.parse(h.despues_json)), JSON.stringify(h));
r = await guardar(completos);
comprobar("Guardar lo mismo: sin cambios y sin historial nuevo", r.cuerpo.sin_cambios === true && historial().length === 2);
r = await guardar({ ...completos, registro_sanitario: "" });
comprobar("Vaciar un opcional: 200 y queda vacío", r.estado === 200 && r.cuerpo.clinica.registro_sanitario === "");
comprobar("Sigue habiendo una sola fila", sql("SELECT COUNT(*) n FROM clinica")[0].n === 1);

// ── Lectura y historial ──
r = await pedir("/api/clinica", { cookie: lectura });
comprobar("Lectura ve los datos actuales", r.cuerpo.clinica?.nombre === "Clínica Inventada" && r.cuerpo.clinica.telefono === "+34 600 000 000");
r = await pedir("/api/clinica/historial", { cookie: admin });
comprobar("Admin ve el historial (3 entradas, la más reciente primero, con quién)",
  r.cuerpo.entradas?.length === 3 && r.cuerpo.entradas[0].antes.registro_sanitario === "RS-0000" && r.cuerpo.entradas[0].usuario_nombre === "Admin de Prueba", JSON.stringify(r.cuerpo).slice(0, 200));

// ── Nada se borra ──
let borrado = "permitido";
try { sql("DELETE FROM clinica"); } catch { borrado = "bloqueado"; }
comprobar("La base de datos impide borrar los datos de la clínica", borrado === "bloqueado");
let segunda = "permitida";
try { sql("INSERT INTO clinica (id, nombre, actualizado_por) VALUES (2, 'Otra', 1)"); } catch { segunda = "bloqueada"; }
comprobar("…y no admite una segunda fila", segunda === "bloqueada");

terminar();
