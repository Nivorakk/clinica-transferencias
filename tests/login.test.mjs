// Inicio de sesión, cookie, cambio de contraseña, cierre de sesión y bloqueo tras 5 fallos.
import { pedir, comprobar, terminar, CLAVE } from "./ayudas.mjs";
const NUEVA = CLAVE + "-Nueva";
const login = (usuario, contrasena) => pedir("/api/login", { metodo: "POST", datos: { usuario, contrasena } });

let r = await pedir("/api/yo");
comprobar("Sin sesión, /api/yo da 401", r.estado === 401, r.estado);

const malaClave = await login("prueba", "incorrecta-123");
const noExiste = await login("nadie", "incorrecta-123");
comprobar("Contraseña mala da 401", malaClave.estado === 401, malaClave.estado);
comprobar("Usuario inexistente da 401", noExiste.estado === 401, noExiste.estado);
comprobar("Mismo mensaje en ambos casos (no revela qué usuarios existen)", malaClave.cuerpo.error === noExiste.cuerpo.error);

r = await login("PRUEBA", CLAVE);
comprobar("Login correcto (sin distinguir mayúsculas en el usuario) da 200", r.estado === 200, r.estado);
const sc = r.setCookie[0] || "";
comprobar("Cookie con prefijo __Host-", sc.startsWith("__Host-app_sesion="));
comprobar("Cookie HttpOnly, Secure y SameSite=Strict", /;\s*HttpOnly/i.test(sc) && /;\s*Secure/i.test(sc) && /;\s*SameSite=Strict/i.test(sc));
comprobar("Cookie sin Max-Age ni Expires (se borra al cerrar el navegador)", !/max-age|expires/i.test(sc));
comprobar("La API responde con Cache-Control: no-store", r.cabeceras.get("cache-control") === "no-store");
const cookie = sc.split(";")[0];

r = await pedir("/api/yo", { cookie });
comprobar("Con sesión, /api/yo dice debe_cambiar = true", r.estado === 200 && r.cuerpo.debe_cambiar === true, JSON.stringify(r.cuerpo));
comprobar("/api/yo no devuelve hash ni sal", !("hash_contrasena" in r.cuerpo) && !("sal" in r.cuerpo));

r = await pedir("/api/cambiar-contrasena", { metodo: "POST", cookie, origen: "https://web-maliciosa.example", datos: { actual: CLAVE, nueva: NUEVA } });
comprobar("Petición desde otra web da 403", r.estado === 403, r.estado);
r = await pedir("/api/cambiar-contrasena", { metodo: "POST", cookie, datos: { actual: CLAVE, nueva: "corta" } });
comprobar("Contraseña nueva de menos de 12 caracteres da 400", r.estado === 400, r.estado);
r = await pedir("/api/cambiar-contrasena", { metodo: "POST", cookie, datos: { actual: "mal-mal-mal-mal", nueva: NUEVA } });
comprobar("Contraseña actual incorrecta da 400", r.estado === 400, r.estado);
r = await pedir("/api/cambiar-contrasena", { metodo: "POST", cookie, datos: { actual: CLAVE, nueva: CLAVE } });
comprobar("Nueva igual a la actual da 400", r.estado === 400, r.estado);
r = await pedir("/api/cambiar-contrasena", { metodo: "POST", cookie, datos: { actual: CLAVE, nueva: NUEVA } });
comprobar("Cambio de contraseña correcto da 200", r.estado === 200, r.estado);
r = await pedir("/api/yo", { cookie });
comprobar("Tras el cambio, debe_cambiar = false", r.cuerpo.debe_cambiar === false);

comprobar("La contraseña antigua ya no sirve", (await login("prueba", CLAVE)).estado === 401);
r = await login("prueba", NUEVA);
comprobar("La contraseña nueva sí sirve", r.estado === 200, r.estado);
const cookie2 = r.setCookie[0].split(";")[0];

r = await pedir("/api/logout", { metodo: "POST", cookie: cookie2 });
comprobar("Cerrar sesión da 200 y borra la cookie", r.estado === 200 && /Max-Age=0/.test(r.setCookie[0] || ""));
comprobar("La cookie antigua ya no sirve tras cerrar sesión", (await pedir("/api/yo", { cookie: cookie2 })).estado === 401);

const estados = [];
for (let i = 0; i < 5; i++) estados.push((await login("prueba", "fallo-fallo-" + i)).estado);
comprobar("Fallos 1-4 dan 401 y el 5.º bloquea (429)", estados.join(",") === "401,401,401,401,429", estados.join(","));
comprobar("Bloqueada: ni con la contraseña correcta deja entrar", (await login("prueba", NUEVA)).estado === 429);

comprobar("Ruta inexistente da 404", (await pedir("/api/no-existe", { cookie })).estado === 404);
terminar();
