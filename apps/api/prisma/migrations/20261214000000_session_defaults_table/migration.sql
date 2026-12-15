-- CreateTable
CREATE TABLE `SessionDefaults` (
    `id` INTEGER NOT NULL DEFAULT 1,
    `enabled` BOOLEAN NOT NULL DEFAULT true,
    `windowStart` INTEGER NOT NULL DEFAULT 7,
    `windowEnd` INTEGER NOT NULL DEFAULT 21,
    `replyMinMinutes` INTEGER NOT NULL DEFAULT 1,
    `replyMaxMinutes` INTEGER NOT NULL DEFAULT 60,
    `warmupMinMinutes` INTEGER NOT NULL DEFAULT 10,
    `warmupMaxMinutes` INTEGER NOT NULL DEFAULT 15,
    `maxMessagesPerDay` INTEGER NOT NULL DEFAULT 60,
    `mediaChancePercent` INTEGER NOT NULL DEFAULT 15,
    `mediaMinAgeDays` INTEGER NOT NULL DEFAULT 3,
    `rampDays` INTEGER NOT NULL DEFAULT 21,

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
