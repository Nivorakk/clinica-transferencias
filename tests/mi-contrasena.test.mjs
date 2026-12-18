// «Cambiar mi contraseña»: cualquier usuario (admin o lectura) cambia la suya cuando quiera,
// no solo la primera vez. Usa POST /api/cambiar-contrasena. Cuentas inventadas creadas aquí mismo
// (no se toca la contraseña de test-admin ni test-lectura, que usan las demás pruebas).
import { pedir, entrar as entrarCookie, comprobar, terminar, sufijo, sql } from "./ayudas.mjs";

const login = (usuario, contrasena) => pedir("/api/login", { metodo: "POST", datos: { usuario, contrasena } });
const cookieDe = (r) => (r.estado === 200 ? r.setCookie[0].split(";")[0] : null);
const cambiar = (cookie, actual, nueva, extra = {}) =>
  pedir("/api/cambiar-contrasena", { metodo: "POST", cookie, datos: { actual, nueva }, ...extra });

const admin = await entrarCookie("test-admin");

comprobar("Sin sesión no se puede cambiar (401)", (await cambiar(null, "lo-que-sea-123", "otra-cosa-1234")).estado === 401);

for (const rol of ["lectura", "admin"]) {
  const usuario = `mi.clave.${rol}.${sufijo}`;
  let r = await pedir("/api/usuarios", { metodo: "POST", cookie: admin, datos: { nombre: `Cuenta Inventada ${rol}`, usuario, rol } });
  const id = r.cuerpo.usuario.id;
  const temporal = r.cuerpo.contrasena_temporal;

  // Primero el cambio obligatorio de la primera vez (deja debe_cambiar = 0).
  let cookie = cookieDe(await login(usuario, temporal));
  const primera = `Primera-${sufijo}-Inventada-1`;
  r = await cambiar(cookie, temporal, primera);
  comprobar(`[${rol}] Cambio obligatorio de la primera vez (200)`, r.estado === 200, r.estado);
  r = await pedir("/api/yo", { cookie });
  comprobar(`[${rol}] Ya no debe cambiarla (debe_cambiar = false)`, r.cuerpo.debe_cambiar === false);

  // Ahora, el cambio voluntario («Cambiar mi contraseña»), con otra sesión abierta en otro ordenador.
  const otra = cookieDe(await login(usuario, primera));
  comprobar(`[${rol}] Hay una segunda sesión abierta`, (await pedir("/api/yo", { cookie: otra })).estado === 200);

  const segunda = `Segunda-${sufijo}-Inventada-2`;
  r = await cambiar(cookie, primera, segunda, { origen: "https://web-maliciosa.example" });
  comprobar(`[${rol}] Desde otra web da 403`, r.estado === 403, r.estado);
  r = await cambiar(cookie, "no-es-la-actual-123", segunda);
  comprobar(`[${rol}] Con la contraseña actual mal da 400`, r.estado === 400, r.estado);
  r = await cambiar(cookie, primera, "corta");
  comprobar(`[${rol}] Con una nueva de menos de 12 caracteres da 400`, r.estado === 400, r.estado);
  r = await cambiar(cookie, primera, primera);
  comprobar(`[${rol}] Con la nueva igual a la actual da 400`, r.estado === 400, r.estado);
  comprobar(`[${rol}] Tras los intentos fallidos, la contraseña no ha cambiado`, (await login(usuario, primera)).estado === 200);

  r = await cambiar(cookie, primera, segunda);
  comprobar(`[${rol}] Cambio voluntario correcto (200)`, r.estado === 200, r.estado);
  r = await pedir("/api/yo", { cookie });
  comprobar(`[${rol}] Sigue dentro en esta sesión, sin que le pida cambiarla otra vez`, r.estado === 200 && r.cuerpo.debe_cambiar === false);
  comprobar(`[${rol}] La otra sesión se ha cerrado`, (await pedir("/api/yo", { cookie: otra })).estado === 401);
  comprobar(`[${rol}] La contraseña anterior ya no sirve`, (await login(usuario, primera)).estado === 401);
  comprobar(`[${rol}] La nueva sí sirve`, (await login(usuario, segunda)).estado === 200);

  const historial = sql(`SELECT antes_json, despues_json FROM historial_cambios WHERE tabla = 'usuarios' AND registro_id = ${id} AND accion = 'cambio_contrasena' ORDER BY id`);
  comprobar(`[${rol}] El historial apunta los dos cambios`, historial.length === 2, historial.length);
  const texto = JSON.stringify(historial);
  comprobar(`[${rol}] El historial no guarda contraseñas, hash ni sal`, !texto.includes(primera) && !texto.includes(segunda) && !/hash|sal"/.test(texto));
}

terminar();
