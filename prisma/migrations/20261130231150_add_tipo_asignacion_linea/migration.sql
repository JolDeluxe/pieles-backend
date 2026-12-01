-- AlterTable
ALTER TABLE `usuarios_lineas_produccion` ADD COLUMN `tipo_asignacion` ENUM('TITULAR', 'APOYO') NOT NULL DEFAULT 'TITULAR';

-- CreateIndex
CREATE INDEX `usuarios_lineas_produccion_tipo_asignacion_idx` ON `usuarios_lineas_produccion`(`tipo_asignacion`);
