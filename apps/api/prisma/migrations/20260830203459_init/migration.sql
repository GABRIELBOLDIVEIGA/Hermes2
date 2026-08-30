-- CreateTable
CREATE TABLE `Session` (
    `id` VARCHAR(191) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `label` VARCHAR(191) NULL,
    `phone` VARCHAR(191) NULL,
    `chatId` VARCHAR(191) NULL,
    `status` ENUM('STOPPED', 'STARTING', 'SCAN_QR_CODE', 'WORKING', 'FAILED') NOT NULL DEFAULT 'STOPPED',
    `enabled` BOOLEAN NOT NULL DEFAULT true,
    `windowStart` INTEGER NOT NULL DEFAULT 7,
    `windowEnd` INTEGER NOT NULL DEFAULT 21,
    `timezone` VARCHAR(191) NOT NULL DEFAULT 'America/Sao_Paulo',
    `replyMinMinutes` INTEGER NOT NULL DEFAULT 1,
    `replyMaxMinutes` INTEGER NOT NULL DEFAULT 60,
    `warmupMinMinutes` INTEGER NOT NULL DEFAULT 10,
    `warmupMaxMinutes` INTEGER NOT NULL DEFAULT 25,
    `warmupUntil` DATETIME(3) NULL,
    `connectedAt` DATETIME(3) NULL,
    `maxMessagesPerDay` INTEGER NOT NULL DEFAULT 60,
    `maxConcurrentConversations` INTEGER NOT NULL DEFAULT 5,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `Session_name_key`(`name`),
    UNIQUE INDEX `Session_phone_key`(`phone`),
    UNIQUE INDEX `Session_chatId_key`(`chatId`),
    INDEX `Session_status_enabled_idx`(`status`, `enabled`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Script` (
    `id` VARCHAR(191) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `source` VARCHAR(191) NOT NULL DEFAULT 'shrek.txt',
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ScriptLine` (
    `id` VARCHAR(191) NOT NULL,
    `scriptId` VARCHAR(191) NOT NULL,
    `index` INTEGER NOT NULL,
    `text` TEXT NOT NULL,

    UNIQUE INDEX `ScriptLine_scriptId_index_key`(`scriptId`, `index`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Conversation` (
    `id` VARCHAR(191) NOT NULL,
    `sessionAId` VARCHAR(191) NOT NULL,
    `sessionBId` VARCHAR(191) NOT NULL,
    `scriptId` VARCHAR(191) NOT NULL,
    `cursor` INTEGER NOT NULL DEFAULT 0,
    `nextSpeakerId` VARCHAR(191) NOT NULL,
    `status` ENUM('ACTIVE', 'COMPLETED', 'ABORTED') NOT NULL DEFAULT 'ACTIVE',
    `lastMessageAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `Conversation_sessionAId_sessionBId_status_idx`(`sessionAId`, `sessionBId`, `status`),
    INDEX `Conversation_status_lastMessageAt_idx`(`status`, `lastMessageAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Message` (
    `id` VARCHAR(191) NOT NULL,
    `conversationId` VARCHAR(191) NULL,
    `fromSessionId` VARCHAR(191) NULL,
    `toSessionId` VARCHAR(191) NULL,
    `text` TEXT NOT NULL,
    `status` ENUM('SCHEDULED', 'SENT', 'FAILED', 'RECEIVED') NOT NULL,
    `wahaMessageId` VARCHAR(191) NULL,
    `scheduledFor` DATETIME(3) NULL,
    `deferrals` INTEGER NOT NULL DEFAULT 0,
    `sentAt` DATETIME(3) NULL,
    `error` TEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `Message_fromSessionId_sentAt_idx`(`fromSessionId`, `sentAt`),
    INDEX `Message_conversationId_idx`(`conversationId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `IgnoredMessage` (
    `id` VARCHAR(191) NOT NULL,
    `sessionName` VARCHAR(191) NOT NULL,
    `fromChatId` VARCHAR(191) NOT NULL,
    `preview` TEXT NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `IgnoredMessage_createdAt_idx`(`createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `ScriptLine` ADD CONSTRAINT `ScriptLine_scriptId_fkey` FOREIGN KEY (`scriptId`) REFERENCES `Script`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Conversation` ADD CONSTRAINT `Conversation_sessionAId_fkey` FOREIGN KEY (`sessionAId`) REFERENCES `Session`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Conversation` ADD CONSTRAINT `Conversation_sessionBId_fkey` FOREIGN KEY (`sessionBId`) REFERENCES `Session`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Conversation` ADD CONSTRAINT `Conversation_scriptId_fkey` FOREIGN KEY (`scriptId`) REFERENCES `Script`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Message` ADD CONSTRAINT `Message_conversationId_fkey` FOREIGN KEY (`conversationId`) REFERENCES `Conversation`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Message` ADD CONSTRAINT `Message_fromSessionId_fkey` FOREIGN KEY (`fromSessionId`) REFERENCES `Session`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Message` ADD CONSTRAINT `Message_toSessionId_fkey` FOREIGN KEY (`toSessionId`) REFERENCES `Session`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
