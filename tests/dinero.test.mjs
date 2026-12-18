// public/js/dinero.js: pasar de euros escritos a céntimos y al revés (sin servidor).
import { pathToFileURL } from "node:url";
import { join } from "node:path";
import { PROYECTO, comprobar, terminar } from "./ayudas.mjs";
const { parsearEuros, formatearEuros, centimosATexto } = await import(pathToFileURL(join(PROYECTO, "public", "js", "dinero.js")).href);

const casos = [
  ["60", 6000], ["60,5", 6050], ["60,50", 6050], ["60.50", 6050], ["60.5", 6050],
  ["1.234,56", 123456], ["1234,56", 123456], ["1.234", 123400], ["1.234.567,89", 123456789],
  [" 62,50 € ", 6250], ["0", 0], ["0,01", 1], ["0,1", 10], ["0.07", 7],
  ["", null], ["abc", null], ["60,505", null], ["-5", null], ["1,2,3", null], ["12.34.56", null], ["60€50", null], ["60 50", null],
  ["€60", 6000], ["€ 60,50", 6050], ["60€", 6000], ["1.23,45", null], ["9999999999", null],
];
for (const [texto, esperado] of casos) {
  const obtenido = parsearEuros(texto);
  comprobar(`parsearEuros(${JSON.stringify(texto)}) = ${esperado}`, obtenido === esperado, obtenido);
}
for (const [c, esperado] of [[0, "0,00 €"], [1, "0,01 €"], [6050, "60,50 €"], [123456, "1.234,56 €"], [123456789, "1.234.567,89 €"], [100000, "1.000,00 €"]]) {
  comprobar(`formatearEuros(${c}) = "${esperado}"`, formatearEuros(c) === esperado, formatearEuros(c));
}
// Lo que muestra el formulario al editar se vuelve a leer igual.
for (const c of [0, 1, 99, 6000, 6250, 123456, 99999999]) {
  comprobar(`Ida y vuelta de ${c} céntimos`, parsearEuros(centimosATexto(c)) === c, centimosATexto(c));
}
terminar();
