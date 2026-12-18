-- Tipo del justificante (detectado por el Worker a partir del contenido, no del nombre):
-- 'image/jpeg', 'image/png', 'image/webp' o 'application/pdf'.
ALTER TABLE pagos ADD COLUMN imagen_tipo TEXT;
