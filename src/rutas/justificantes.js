// Justificantes de pago (imágenes o PDF) guardados en R2.
// - R2 nunca es público: los archivos solo se sirven por aquí, con sesión y "Cache-Control: private, no-store".
// - La clave en R2 es un UUID aleatorio: nunca el nombre del paciente ni el nombre original del archivo.
// - Nada se borra: al sustituir un justificante, el anterior se queda en R2 y el cambio va al historial.

import { json, error, leerJson, idValido, isoAhora, CABECERAS_SEGURIDAD } from "../lib/util.js";
import { TAMANO_MAXIMO, EXTENSIONES, detectarTipo, contenidoValido, sha256Hex, huellaValida } from "../lib/archivos.js";

// Otros pagos que ya tienen un justificante con esa misma huella (incluidos los anulados).
async function pagosConHuella(env, huella, excluirId = 0) {
  const { results } = await env.DB.prepare(
    `SELECT p.id, p.fecha_pago, p.importe_centimos, pa.nombre_completo AS paciente_nombre,
            p.anulado_en IS NOT NULL AS anulado
       FROM pagos p JOIN pacientes pa ON pa.id = p.paciente_id
      WHERE p.imagen_hash = ? AND p.id <> ?
      ORDER BY p.fecha_pago DESC LIMIT 5`
  ).bind(huella, excluirId).all();
  return results.map((r) => ({ ...r, anulado: r.anulado === 1 }));
}

// POST /api/justificantes/comprobar  { huella, pago_id? }
// El navegador calcula la huella SHA-256 antes de subir, para avisar de repetidos antes de guardar nada.
export async function comprobar(request, env) {
  const datos = await leerJson(request);
  if (!huellaValida(datos?.huella)) return error("Huella no válida.", 400);
  const excluir = idValido(datos.pago_id) || 0;
  return json({ duplicados: await pagosConHuella(env, datos.huella, excluir) });
}

// PUT /api/pagos/:id/justificante   Cuerpo: el archivo tal cual (no multipart).
// Cabecera opcional "X-Confirmar-Duplicado: 1" para guardar un justificante ya usado en otro pago.
export async function subir(request, env, ctx) {
  const id = idValido(ctx.params.id);
  if (!id) return error("Pago no válido.", 400);

  const declarado = Number(request.headers.get("Content-Length") || 0);
  if (declarado > TAMANO_MAXIMO) return error("El archivo supera el máximo de 10 MB.", 413);

  const pago = await env.DB.prepare(
    "SELECT id, imagen_ruta, imagen_hash, imagen_tipo, anulado_en FROM pagos WHERE id = ?"
  ).bind(id).first();
  if (!pago) return error("El pago no existe.", 404);
  if (pago.anulado_en) return error("Este pago está anulado (en la papelera). Restáuralo antes de cambiarlo.", 409);

  const contenido = await request.arrayBuffer();
  if (!contenido.byteLength) return error("El archivo está vacío.", 400);
  if (contenido.byteLength > TAMANO_MAXIMO) return error("El archivo supera el máximo de 10 MB.", 413);

  const tipo = detectarTipo(new Uint8Array(contenido, 0, Math.min(16, contenido.byteLength)));
  if (!tipo) return error("Formato no admitido. Sube una imagen JPEG, PNG o WebP, o un PDF.", 415);
  if (!contenidoValido(tipo, new Uint8Array(contenido))) {
    return error("El archivo está dañado o incompleto. Ábrelo en tu ordenador para comprobarlo y vuelve a guardarlo o descargarlo.", 422);
  }

  const huella = await sha256Hex(contenido);
  if (huella === pago.imagen_hash) return json({ ok: true, sin_cambios: true });

  if (request.headers.get("X-Confirmar-Duplicado") !== "1") {
    const duplicados = await pagosConHuella(env, huella, id);
    if (duplicados.length) {
      return error("Este justificante ya está en otro pago.", 409, { codigo: "justificante_duplicado", duplicados });
    }
  }

  const clave = `justificantes/${crypto.randomUUID()}`;
  await env.JUSTIFICANTES.put(clave, contenido, {
    httpMetadata: { contentType: tipo },
    sha256: huella, // R2 comprueba que el archivo ha llegado entero
  });

  const antes = { imagen_ruta: pago.imagen_ruta, imagen_hash: pago.imagen_hash, imagen_tipo: pago.imagen_tipo };
  const despues = { imagen_ruta: clave, imagen_hash: huella, imagen_tipo: tipo };
  await env.DB.batch([
    env.DB.prepare(
      "UPDATE pagos SET imagen_ruta = ?, imagen_hash = ?, imagen_tipo = ?, editado = ? WHERE id = ? AND anulado_en IS NULL"
    ).bind(clave, huella, tipo, isoAhora(), id),
    env.DB.prepare(
      `INSERT INTO historial_cambios (usuario_id, accion, tabla, registro_id, antes_json, despues_json)
       VALUES (?, 'edicion', 'pagos', ?, ?, ?)`
    ).bind(ctx.usuario.id, id, JSON.stringify(antes), JSON.stringify(despues)),
  ]);
  return json({ ok: true, tipo });
}

// Claves de R2 que ha tenido este pago y siguen guardadas: la actual y las versiones anteriores
// que se sustituyeron (están en el historial). Se excluyen las que ya se eliminaron antes.
async function archivosDelPago(env, id, rutaActual) {
  const { results } = await env.DB.prepare(
    `SELECT antes_json, despues_json FROM historial_cambios WHERE tabla = 'pagos' AND registro_id = ?`
  ).bind(id).all();
  const vistas = new Set();
  const eliminadas = new Set();
  for (const fila of results) {
    const antes = JSON.parse(fila.antes_json || "null") || {};
    const despues = JSON.parse(fila.despues_json || "null") || {};
    for (const ruta of [antes.imagen_ruta, despues.imagen_ruta, antes.archivo_anterior]) if (ruta) vistas.add(ruta);
    if (despues.justificante_eliminado === true) {
      if (antes.imagen_ruta) eliminadas.add(antes.imagen_ruta);
      if (antes.archivo_anterior) eliminadas.add(antes.archivo_anterior);
    }
  }
  // Solo claves generadas por el servidor ("justificantes/<UUID>"), por si acaso.
  const anteriores = [...vistas].filter(
    (ruta) => ruta !== rutaActual && !eliminadas.has(ruta) && /^justificantes\/[0-9a-f-]{36}$/.test(ruta)
  );
  return anteriores;
}

// POST /api/pagos/:id/justificante/eliminar  { motivo }  (solo admin; también en pagos anulados)
// Única excepción a "nada se borra": borra el ARCHIVO del justificante (el actual y todas las versiones
// anteriores de ese pago) cuando se adjuntó por error. El pago NO se borra.
// Cada archivo borrado deja su propia entrada en el historial, con el motivo.
export async function eliminar(request, env, ctx) {
  const id = idValido(ctx.params.id);
  if (!id) return error("Pago no válido.", 400);
  const datos = await leerJson(request);
  const motivo = typeof datos?.motivo === "string" ? datos.motivo.trim().replace(/\s+/g, " ") : "";
  if (motivo.length < 3) return error("Escribe el motivo por el que se elimina el archivo.", 400);
  if (motivo.length > 300) return error("El motivo admite como máximo 300 caracteres.", 400);

  const pago = await env.DB.prepare("SELECT imagen_ruta, imagen_hash, imagen_tipo FROM pagos WHERE id = ?").bind(id).first();
  if (!pago) return error("El pago no existe.", 404);
  const anteriores = await archivosDelPago(env, id, pago.imagen_ruta);
  if (!pago.imagen_ruta && !anteriores.length) return error("Este pago no tiene ningún archivo de justificante.", 409);

  // Primero se borran los archivos: si después fallara la base de datos, repetir la operación es seguro
  // (borrar en R2 algo que ya no existe no da error) y ningún archivo se queda guardado por accidente.
  const claves = [pago.imagen_ruta, ...anteriores].filter(Boolean);
  await env.JUSTIFICANTES.delete(claves);

  const ahora = isoAhora();
  const consultas = [];
  if (pago.imagen_ruta) {
    const antes = { imagen_ruta: pago.imagen_ruta, imagen_hash: pago.imagen_hash, imagen_tipo: pago.imagen_tipo };
    const despues = { imagen_ruta: null, imagen_hash: null, imagen_tipo: null, justificante_eliminado: true, motivo };
    consultas.push(
      env.DB.prepare(
        "UPDATE pagos SET imagen_ruta = NULL, imagen_hash = NULL, imagen_tipo = NULL, editado = ? WHERE id = ? AND imagen_ruta = ?"
      ).bind(ahora, id, pago.imagen_ruta),
      // Solo se apunta si el UPDATE anterior ha cambiado la fila (evita dobles entradas si se pulsa dos veces).
      env.DB.prepare(
        `INSERT INTO historial_cambios (usuario_id, accion, tabla, registro_id, antes_json, despues_json)
         SELECT ?, 'edicion', 'pagos', ?, ?, ? WHERE changes() = 1`
      ).bind(ctx.usuario.id, id, JSON.stringify(antes), JSON.stringify(despues))
    );
  }
  for (const ruta of anteriores) {
    // Una entrada por cada versión anterior borrada, salvo que ya esté apuntada (doble clic).
    consultas.push(
      env.DB.prepare(
        `INSERT INTO historial_cambios (usuario_id, accion, tabla, registro_id, antes_json, despues_json)
         SELECT ?, 'edicion', 'pagos', ?, ?, ?
          WHERE NOT EXISTS (
            SELECT 1 FROM historial_cambios
             WHERE tabla = 'pagos' AND registro_id = ?
               AND json_extract(antes_json, '$.archivo_anterior') = ?
               AND json_extract(despues_json, '$.justificante_eliminado') = 1)`
      ).bind(
        ctx.usuario.id,
        id,
        JSON.stringify({ archivo_anterior: ruta }),
        JSON.stringify({ archivo_anterior: null, justificante_eliminado: true, motivo }),
        id,
        ruta
      )
    );
  }
  const resultados = await env.DB.batch(consultas);
  const apuntados = resultados.filter((r, i) => !(pago.imagen_ruta && i === 0) && r.meta.changes === 1).length;
  if (!apuntados) return error("El justificante ya se había eliminado o cambiado. Recarga la página.", 409);
  return json({ ok: true, archivos_eliminados: apuntados });
}

// Si el justificante se abre en una pestaña (PDF o "Abrir en pestaña nueva") y no se puede mostrar,
// se responde con una página sencilla que lo explica, en vez de un PDF roto o un texto JSON.
function seAbreEnPestana(request) {
  const destino = request.headers.get("Sec-Fetch-Dest");
  if (destino) return destino === "document";
  return (request.headers.get("Accept") || "").includes("text/html");
}

function paginaAviso(titulo, texto, estado) {
  // Solo texto fijo: nunca datos del paciente. Sin scripts.
  const html = `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>${titulo}</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>body{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;background:#F4F7F3;color:#2F4C33;display:grid;place-items:center;min-height:100vh;margin:0;padding:24px;box-sizing:border-box}
main{background:#fff;border-radius:12px;padding:32px;max-width:480px;box-shadow:0 4px 20px rgba(47,76,51,.12)}h1{font-size:1.3rem;margin:0 0 12px}p{line-height:1.5;margin:0 0 8px}</style>
</head><body><main><h1>${titulo}</h1><p>${texto}</p><p>Puedes cerrar esta pestaña.</p></main></body></html>`;
  return new Response(html, {
    status: estado,
    headers: {
      ...CABECERAS_SEGURIDAD,
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "private, no-store",
    },
  });
}

// GET /api/pagos/:id/justificante  → el archivo, solo con sesión (admin o lectura).
export async function ver(request, env, ctx) {
  const pestana = seAbreEnPestana(request);
  const fallo = (mensajeApi, titulo, texto, estado) =>
    pestana ? paginaAviso(titulo, texto, estado) : error(mensajeApi, estado);

  const id = idValido(ctx.params.id);
  if (!id) return fallo("Pago no válido.", "Justificante no válido", "La dirección no corresponde a ningún pago.", 400);
  const pago = await env.DB.prepare("SELECT imagen_ruta, imagen_tipo, anulado_en FROM pagos WHERE id = ?").bind(id).first();
  // La papelera es solo de admin: el rol lectura no ve los justificantes de pagos anulados.
  if (pago?.anulado_en && ctx.usuario.rol !== "admin") {
    return fallo("Este pago no tiene justificante.", "Este pago no tiene justificante", "Todavía no se ha subido ningún archivo para este pago.", 404);
  }
  if (!pago?.imagen_ruta) {
    return fallo("Este pago no tiene justificante.", "Este pago no tiene justificante", "Todavía no se ha subido ningún archivo para este pago.", 404);
  }

  const objeto = await env.JUSTIFICANTES.get(pago.imagen_ruta);
  const tipo = EXTENSIONES[pago.imagen_tipo] ? pago.imagen_tipo : null;
  // Se lee entero (máximo 10 MB) para comprobar que no está vacío ni dañado antes de mandarlo.
  const contenido = objeto ? new Uint8Array(await objeto.arrayBuffer()) : null;
  if (!contenido || !tipo || !contenidoValido(tipo, contenido)) {
    return fallo(
      "El archivo del justificante está vacío, dañado o no se encuentra.",
      "No se puede mostrar el justificante",
      "El archivo guardado está vacío, dañado o no se encuentra. Un administrador puede volver a subirlo desde «Editar» en la pantalla de Pagos.",
      404
    );
  }

  return new Response(contenido, {
    headers: {
      ...CABECERAS_SEGURIDAD,
      // Para que el visor de PDF del navegador funcione: sin scripts ni nada externo.
      "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; object-src 'self'; frame-ancestors 'none'",
      "Content-Type": tipo,
      "Content-Length": String(contenido.byteLength),
      "Content-Disposition": `inline; filename="justificante-${id}.${EXTENSIONES[tipo]}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
