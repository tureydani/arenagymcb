-- ventas.id_grupo_venta: agrupa varias filas de `ventas` que comparten una
-- misma venta mixta (varios canal_cobro para un solo cobro). Mismo rol que
-- pagos.id_grupo_pago. Ver docs/superpowers/specs/2026-11-29-ventas-mixtas-design.md.
ALTER TABLE ventas ADD COLUMN id_grupo_venta UUID;
