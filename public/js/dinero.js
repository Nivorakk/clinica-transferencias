// Importes: en la base de datos y en la API siempre en céntimos (número entero).
// Aquí se convierte el texto que escribe la administración ("60", "60,50", "1.234,56 €") a céntimos
// y al revés, trabajando con el texto para no tener errores de redondeo con decimales.

// Devuelve los céntimos (entero) o null si el texto no es un importe válido.
export function parsearEuros(texto) {
  // El símbolo € y los espacios solo se admiten al principio o al final ("62,50 €").
  // Si aparecen en medio ("60€50", "60 50") es un error de tecleo: mejor rechazarlo que adivinar.
  let t = String(texto ?? "").trim().replace(/^€\s*/, "").replace(/\s*€$/, "");
  if (!t || /[\s€]/.test(t)) return null;

  if (t.includes(",")) {
    // Formato español: el punto separa miles y la coma, los decimales.
    if (!/^\d{1,3}(\.\d{3})*,\d{1,2}$|^\d+,\d{1,2}$/.test(t)) return null;
    t = t.replace(/\./g, "").replace(",", ".");
  } else if (/^\d{1,3}(\.\d{3})+$/.test(t)) {
    t = t.replace(/\./g, ""); // "1.234" → miles
  } else if (!/^\d+(\.\d{1,2})?$/.test(t)) {
    return null; // "60.5" o "60.50" se aceptan como decimales
  }

  const [enteros, decimales = ""] = t.split(".");
  if (enteros.length > 9) return null;
  return Number(enteros) * 100 + Number(decimales.padEnd(2, "0"));
}

// 123456 → "1.234,56 €"
export function formatearEuros(centimos) {
  if (!Number.isSafeInteger(centimos)) return "";
  const signo = centimos < 0 ? "-" : "";
  const abs = Math.abs(centimos);
  const enteros = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const decimales = String(abs % 100).padStart(2, "0");
  return `${signo}${enteros},${decimales} €`;
}

// 6050 → "60,50" (para rellenar un campo de formulario)
export function centimosATexto(centimos) {
  return formatearEuros(centimos).replace(" €", "");
}
