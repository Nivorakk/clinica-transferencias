// Importes altos: pagos de más de 300 € y tarifas de más de 150 € por sesión exigen confirmación expresa (protege de errores de tecleo,
// como escribir 6250 en lugar de 62,50). El navegador pregunta y reenvía con
// "confirmar_importe_alto": true; si no viene confirmado, el Worker lo rechaza con 409.

import { error } from "./util.js";

export const UMBRAL_CONFIRMACION_CENTIMOS = 30000; // 300,00 € (pagos)
export const UMBRAL_TARIFA_CENTIMOS = 15000; // 150,00 € por sesión (tarifas de pacientes)

const euros = (c) => `${c / 100} €`; // umbrales redondos: 300 €, 150 €

// Devuelve una respuesta 409 si hace falta confirmación y no la hay; si no, null.
// "anterior": importe que ya estaba guardado (en ediciones). Si no cambia, no se vuelve a preguntar.
// "umbral": por defecto el de los pagos (300 €); las tarifas usan UMBRAL_TARIFA_CENTIMOS.
export function exigirConfirmacionImporte(centimos, datos, anterior = null, umbral = UMBRAL_CONFIRMACION_CENTIMOS) {
  if (centimos <= umbral) return null;
  if (anterior === centimos) return null;
  if (datos?.confirmar_importe_alto === true) return null;
  return error(`El importe supera los ${euros(umbral)}. Confírmalo para guardarlo.`, 409, {
    codigo: "importe_alto",
    importe_centimos: centimos,
    umbral_centimos: umbral,
  });
}
