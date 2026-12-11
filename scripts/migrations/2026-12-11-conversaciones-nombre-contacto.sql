-- Nombre de contacto de Telegram (first_name + last_name, o @username de
-- respaldo), capturado por el webhook. Nullable: sin backfill para
-- conversaciones existentes.
ALTER TABLE conversaciones ADD COLUMN nombre_contacto VARCHAR(255);
