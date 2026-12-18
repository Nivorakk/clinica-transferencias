// Aviso de "cambios sin guardar" al salir de una pantalla (cambiar de sección con el menú o cerrar la
// pestaña). La pantalla pone una guardia que dice si hay cambios; app.js la consulta antes de cambiar.
import { confirmar } from "./confirmar.js";

let hayCambios = null; // función () => boolean, o null

export function ponerGuardia(fn) {
  hayCambios = fn;
}
export function quitarGuardia() {
  hayCambios = null;
}

// true si se puede salir (no hay cambios, o la persona acepta perderlos).
export async function puedeSalir() {
  if (!hayCambios || !hayCambios()) return true;
  const salir = await confirmar({
    titulo: "Cambios sin guardar",
    texto: "Has escrito sesiones que todavía no se han guardado. Si sales ahora, se perderán.",
    si: "Salir sin guardar",
    no: "Seguir aquí",
  });
  if (salir) hayCambios = null;
  return salir;
}

// Cerrar o recargar la pestaña: el navegador muestra su propio aviso.
window.addEventListener("beforeunload", (e) => {
  if (hayCambios && hayCambios()) e.preventDefault();
});
