ALTER TABLE `listados_material`
  ADD COLUMN `fecha_requerida_original` DATE NULL;

UPDATE `listados_material`
SET `fecha_requerida_original` = `fecha_requerida`
WHERE `fecha_requerida_original` IS NULL;

ALTER TABLE `listados_material`
  MODIFY `fecha_requerida_original` DATE NOT NULL;

CREATE TABLE `historial_fechas_requeridas_listado` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `listado_material_id` INTEGER NOT NULL,
  `fecha_requerida_anterior` DATE NOT NULL,
  `fecha_requerida_nueva` DATE NOT NULL,
  `usuario_id` INTEGER NOT NULL,
  `fecha_cambio` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX `idx_historial_fecha_requerida_listado` (`listado_material_id`, `fecha_cambio`),
  INDEX `idx_historial_fecha_requerida_usuario` (`usuario_id`, `listado_material_id`),
  PRIMARY KEY (`id`),
  CONSTRAINT `historial_fechas_requeridas_listado_listado_material_id_fkey`
    FOREIGN KEY (`listado_material_id`) REFERENCES `listados_material` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `historial_fechas_requeridas_listado_usuario_id_fkey`
    FOREIGN KEY (`usuario_id`) REFERENCES `usuarios` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
