// La sesión caduca a las 8 horas en el servidor aunque el navegador siga abierto.
import { pedir, entrar, sql, comprobar, terminar } from "./ayudas.mjs";
const cookie = await entrar("test-admin");
comprobar("La sesión funciona", (await pedir("/api/yo", { cookie })).estado === 200);
sql("UPDATE sesiones SET expira = '2000-01-01T00:00:00Z' WHERE usuario_id = (SELECT id FROM usuarios WHERE usuario = 'test-admin')");
comprobar("Pasadas las 8 horas, el servidor rechaza la sesión", (await pedir("/api/yo", { cookie })).estado === 401);
terminar();
