-- idade do chip: primeira conexao, nunca reescrita
ALTER TABLE `Session` ADD COLUMN `firstConnectedAt` DATETIME(3) NULL;

-- rampa do limite diario: dias ate atingir maxMessagesPerDay
ALTER TABLE `Session` ADD COLUMN `rampDays` INTEGER NOT NULL DEFAULT 21;

-- sessoes que ja existem nao sao chips novos: usa a primeira conexao conhecida
UPDATE `Session` SET `firstConnectedAt` = COALESCE(`connectedAt`, `createdAt`)
  WHERE `firstConnectedAt` IS NULL;

-- aquecimento passa a nascer em dias (1 a 2), nao em minutos; sessoes que ja
-- existem mantem o que estiver configurado nelas
ALTER TABLE `Session` ALTER COLUMN `warmupMinMinutes` SET DEFAULT 1440;
ALTER TABLE `Session` ALTER COLUMN `warmupMaxMinutes` SET DEFAULT 2880;
