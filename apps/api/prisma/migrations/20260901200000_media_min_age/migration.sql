-- idade minima do chip para anexar foto ou video
ALTER TABLE `Session` ADD COLUMN `mediaMinAgeDays` INTEGER NOT NULL DEFAULT 3;
