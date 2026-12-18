// Cuentas: desactivar, reactivar y restablecer contraseña.
import { pedir, entrar as entrarCookie, comprobar, terminar, sufijo } from "./ayudas.mjs";
async function entrar(usuario, contrasena) {
  const r = await pedir("/api/login", { metodo: "POST", datos: { usuario, contrasena } });
  return { estado: r.estado, cookie: r.estado === 200 ? r.setCookie[0].split(";")[0] : null };
}
const admin = await entrarCookie("test-admin");
const lectura = await entrarCookie("test-lectura");
const yo = (await pedir("/api/yo", { cookie: admin })).cuerpo;

const nombreUsuario = "pruebacuenta." + sufijo;
let r = await pedir("/api/usuarios", { metodo: "POST", cookie: admin, datos: { nombre: "Cuenta Inventada", usuario: nombreUsuario, rol: "lectura" } });
const id = r.cuerpo.usuario.id;
const temporal = r.cuerpo.contrasena_temporal;
let x = await entrar(nombreUsuario, temporal);
comprobar("La cuenta nueva entra", x.estado === 200);

r = await pedir(`/api/usuarios/${id}/desactivar`, { metodo: "POST", cookie: lectura });
comprobar("Rol lectura no puede desactivar (403)", r.estado === 403, r.estado);
r = await pedir(`/api/usuarios/${id}/restablecer`, { metodo: "POST", cookie: lectura });
comprobar("Rol lectura no puede restablecer (403)", r.estado === 403, r.estado);
r = await pedir(`/api/usuarios/${id}/desactivar`, { metodo: "POST" });
comprobar("Sin sesión no puede desactivar (401)", r.estado === 401, r.estado);
r = await pedir(`/api/usuarios/${yo.id}/desactivar`, { metodo: "POST", cookie: admin });
comprobar("Un admin no puede desactivarse a sí mismo (400)", r.estado === 400, r.estado);
r = await pedir(`/api/usuarios/${yo.id}/restablecer`, { metodo: "POST", cookie: admin });
comprobar("Un admin no puede restablecer su propia contraseña (400)", r.estado === 400, r.estado);
comprobar("Id no numérico da 400", (await pedir(`/api/usuarios/abc/desactivar`, { metodo: "POST", cookie: admin })).estado === 400);
comprobar("Id inexistente da 404", (await pedir(`/api/usuarios/999999/desactivar`, { metodo: "POST", cookie: admin })).estado === 404);

r = await pedir(`/api/usuarios/${id}/desactivar`, { metodo: "POST", cookie: admin });
comprobar("Desactivar da 200", r.estado === 200, r.estado);
comprobar("La sesión abierta de la cuenta desactivada deja de valer", (await pedir("/api/yo", { cookie: x.cookie })).estado === 401);
comprobar("La cuenta desactivada no puede entrar", (await entrar(nombreUsuario, temporal)).estado === 401);
comprobar("Desactivar dos veces no da error", (await pedir(`/api/usuarios/${id}/desactivar`, { metodo: "POST", cookie: admin })).estado === 200);
const lista = (await pedir("/api/usuarios", { cookie: admin })).cuerpo.usuarios;
comprobar("El listado la muestra como desactivada", lista.find((u) => u.id === id)?.activo === false);

comprobar("Reactivar da 200", (await pedir(`/api/usuarios/${id}/activar`, { metodo: "POST", cookie: admin })).estado === 200);
x = await entrar(nombreUsuario, temporal);
comprobar("Reactivada, vuelve a entrar", x.estado === 200, x.estado);

for (let i = 0; i < 5; i++) await entrar(nombreUsuario, "mal-mal-mal-" + i);
comprobar("Tras 5 fallos queda bloqueada", (await entrar(nombreUsuario, temporal)).estado === 429);
r = await pedir(`/api/usuarios/${id}/restablecer`, { metodo: "POST", cookie: admin });
comprobar("Restablecer da 200", r.estado === 200, r.estado);
const nueva = r.cuerpo.contrasena_temporal;
comprobar("Devuelve una temporal nueva y distinta", /^[A-Za-z2-9]{4}(-[A-Za-z2-9]{4}){3}$/.test(nueva || "") && nueva !== temporal);
comprobar("Restablecer cierra sus sesiones abiertas", (await pedir("/api/yo", { cookie: x.cookie })).estado === 401);
comprobar("La temporal antigua ya no sirve", (await entrar(nombreUsuario, temporal)).estado === 401);
const y = await entrar(nombreUsuario, nueva);
comprobar("La temporal nueva sirve y quita el bloqueo", y.estado === 200, y.estado);
comprobar("Tras restablecer, debe cambiar la contraseña", (await pedir("/api/yo", { cookie: y.cookie })).cuerpo.debe_cambiar === true);
terminar();
