import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { MediaModule } from '../media/media.module';
import { WahaModule } from '../waha/waha.module';
import { ConversationsController } from './conversations.controller';
import { ConversationsService } from './conversations.service';
import { GraphService } from './graph.service';
import { MessagesProcessor } from './messages.processor';
import { PairingScheduler } from './pairing.scheduler';
import { PresenceLockService } from './presence-lock.service';
import { MESSAGES_QUEUE } from './queue.constants';

@Module({
  imports: [WahaModule, MediaModule, BullModule.registerQueue({ name: MESSAGES_QUEUE })],
  controllers: [ConversationsController],
  providers: [ConversationsService, MessagesProcessor, PairingScheduler, PresenceLockService, GraphService],
  exports: [ConversationsService],
})
export class ConversationsModule {}
