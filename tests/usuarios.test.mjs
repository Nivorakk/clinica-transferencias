// Usuarios: permisos, validaciones y alta con contraseña temporal.
import { pedir, entrar, comprobar, terminar, sufijo } from "./ayudas.mjs";
const admin = await entrar("test-admin");
const lectura = await entrar("test-lectura");
const adminSinCambiar = await entrar("admin-sin-cambiar");
comprobar("Entran los tres usuarios de prueba", admin && lectura && adminSinCambiar);

let r = await pedir("/api/usuarios");
comprobar("Sin sesión: listar da 401", r.estado === 401, r.estado);
r = await pedir("/api/usuarios", { cookie: lectura });
comprobar("Rol lectura: listar da 403", r.estado === 403, r.estado);
r = await pedir("/api/usuarios", { metodo: "POST", cookie: lectura, datos: { nombre: "X", usuario: "colado-" + sufijo, rol: "admin" } });
comprobar("Rol lectura: crear cuenta da 403", r.estado === 403, r.estado);
r = await pedir("/api/usuarios", { cookie: adminSinCambiar });
comprobar("Admin que aún debe cambiar la contraseña: 403", r.estado === 403 && r.cuerpo.debe_cambiar === true, r.estado);
r = await pedir("/api/usuarios", { metodo: "POST", cookie: admin, origen: "https://web-maliciosa.example", datos: { nombre: "X", usuario: "csrf-" + sufijo, rol: "admin" } });
comprobar("Alta desde otra web: 403", r.estado === 403, r.estado);

r = await pedir("/api/usuarios", { cookie: admin });
comprobar("Admin: listar da 200", r.estado === 200, r.estado);
comprobar("El listado no incluye hash ni sal", !/hash|sal"/.test(JSON.stringify(r.cuerpo)));
comprobar("El listado no se guarda en caché", r.cabeceras.get("cache-control") === "no-store");
comprobar("Estado «debe cambiar» correcto en el listado", r.cuerpo.usuarios?.find((u) => u.usuario === "admin-sin-cambiar")?.debe_cambiar === true);

for (const [datos, desc] of [
  [{ nombre: "", usuario: "vacio-" + sufijo, rol: "lectura" }, "nombre vacío"],
  [{ nombre: "Ana", usuario: "a b", rol: "lectura" }, "usuario con espacio"],
  [{ nombre: "Ana", usuario: "maría", rol: "lectura" }, "usuario con tilde"],
  [{ nombre: "Ana", usuario: "ab", rol: "lectura" }, "usuario de 2 letras"],
  [{ nombre: "Ana", usuario: "rol-" + sufijo, rol: "jefe" }, "rol inventado"],
  [{ nombre: "Ana", usuario: "mail-" + sufijo, rol: "lectura", email: "no-es-email" }, "email no válido"],
]) {
  r = await pedir("/api/usuarios", { metodo: "POST", cookie: admin, datos });
  comprobar(`Rechaza ${desc} (400)`, r.estado === 400, `${r.estado} ${r.cuerpo.error || ""}`);
}

const nuevo = "ana." + sufijo;
r = await pedir("/api/usuarios", { metodo: "POST", cookie: admin, datos: { nombre: "Ana Inventada", usuario: nuevo, rol: "lectura", email: "ana@ejemplo.test" } });
comprobar("Alta correcta da 201", r.estado === 201, r.estado);
const temporal = r.cuerpo.contrasena_temporal;
comprobar("Contraseña temporal de 19 caracteres (4 grupos de 4)", /^[A-Za-z2-9]{4}(-[A-Za-z2-9]{4}){3}$/.test(temporal || ""));
comprobar("La respuesta del alta no incluye hash ni sal", !/hash|"sal"/.test(JSON.stringify(r.cuerpo)));
comprobar("La respuesta del alta no se guarda en caché", r.cabeceras.get("cache-control") === "no-store");
r = await pedir("/api/usuarios", { metodo: "POST", cookie: admin, datos: { nombre: "Otra", usuario: nuevo.toUpperCase(), rol: "lectura" } });
comprobar("Usuario repetido (en mayúsculas) da 409", r.estado === 409, r.estado);

const cookieNueva = await entrar(nuevo, temporal);
comprobar("La cuenta nueva entra con la contraseña temporal", !!cookieNueva);
r = await pedir("/api/yo", { cookie: cookieNueva });
comprobar("La cuenta nueva debe cambiar la contraseña y tiene rol lectura", r.cuerpo.debe_cambiar === true && r.cuerpo.rol === "lectura");
const r2 = await pedir("/api/usuarios", { metodo: "POST", cookie: admin, datos: { nombre: "Luis Inventado", usuario: "luis." + sufijo, rol: "admin" } });
comprobar("Cada alta genera una contraseña temporal distinta", r2.cuerpo.contrasena_temporal && r2.cuerpo.contrasena_temporal !== temporal);
terminar();
