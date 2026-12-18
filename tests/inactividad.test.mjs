// Cierre de sesión por inactividad en el servidor (más de 31 minutos sin actividad).
import { createHash } from "node:crypto";
import { pedir, entrar, sql, comprobar, terminar } from "./ayudas.mjs";
const haceMin = (m) => new Date(Date.now() - m * 60000).toISOString().replace(/\.\d{3}Z$/, "Z");
let deEsta = "";
const fijar = (cookie) => (deEsta = `id = '${createHash("sha256").update(cookie.split("=")[1]).digest("hex")}'`);
const yo = (cookie) => pedir("/api/yo", { cookie });

let cookie = await entrar("test-lectura");
fijar(cookie);
comprobar("Al entrar se guarda la última actividad", !!sql(`SELECT ultima_actividad FROM sesiones WHERE ${deEsta}`)[0]?.ultima_actividad);

sql(`UPDATE sesiones SET ultima_actividad = '${haceMin(20)}' WHERE ${deEsta}`);
comprobar("Con 20 min sin actividad la sesión sigue valiendo", (await yo(cookie)).estado === 200);
let fila = sql(`SELECT ultima_actividad FROM sesiones WHERE ${deEsta}`)[0];
comprobar("Y al usarla se actualiza la última actividad", fila.ultima_actividad > haceMin(1), fila.ultima_actividad);

sql(`UPDATE sesiones SET ultima_actividad = '${haceMin(32)}' WHERE ${deEsta}`);
let r = await yo(cookie);
comprobar("Con 32 min sin actividad el servidor la cierra (401)", r.estado === 401, r.estado);
comprobar("Y explica el motivo (inactividad)", r.cuerpo.motivo === "inactividad", JSON.stringify(r.cuerpo));
comprobar("La sesión se borra de la base de datos", sql(`SELECT COUNT(*) AS n FROM sesiones WHERE ${deEsta}`)[0].n === 0);

cookie = await entrar("test-lectura");
fijar(cookie);
sql(`UPDATE sesiones SET ultima_actividad = '${haceMin(29.5)}' WHERE ${deEsta}`);
r = await pedir("/api/sesion/renovar", { metodo: "POST", cookie });
comprobar("«Seguir conectado» a los 29,5 min da 200", r.estado === 200, r.estado);
fila = sql(`SELECT ultima_actividad FROM sesiones WHERE ${deEsta}`)[0];
comprobar("Renovar pone la última actividad en «ahora»", fila.ultima_actividad > haceMin(1), fila.ultima_actividad);

sql(`UPDATE sesiones SET ultima_actividad = NULL, creada = '${haceMin(40)}' WHERE ${deEsta}`);
comprobar("Sesión antigua sin actividad registrada y creada hace 40 min: se cierra", (await yo(cookie)).estado === 401);
comprobar("Renovar sin sesión da 401", (await pedir("/api/sesion/renovar", { metodo: "POST" })).estado === 401);
terminar();
