-- chance de anexar midia da galeria ao fim de uma fala
ALTER TABLE `Session` ADD COLUMN `mediaChancePercent` INTEGER NOT NULL DEFAULT 15;

-- rastreia qual arquivo da galeria foi enviado em cada mensagem
ALTER TABLE `Message` ADD COLUMN `mediaName` VARCHAR(191) NULL;
ALTER TABLE `Message` ADD COLUMN `mediaType` VARCHAR(191) NULL;
