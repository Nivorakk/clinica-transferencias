-- Migración 0002: última actividad de cada sesión, para cerrarla tras 30 minutos sin uso.
-- Las sesiones que ya existan quedan con NULL y se toma como referencia su fecha de creación.
ALTER TABLE sesiones ADD COLUMN ultima_actividad TEXT;
