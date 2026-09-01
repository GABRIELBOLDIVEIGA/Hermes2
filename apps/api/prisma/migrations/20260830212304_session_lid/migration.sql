-- AlterTable
ALTER TABLE `Session` ADD COLUMN `lid` VARCHAR(191) NULL;

-- CreateIndex
CREATE UNIQUE INDEX `Session_lid_key` ON `Session`(`lid`);

