import { Module } from '@nestjs/common';
import { ConversationsModule } from '../conversations/conversations.module';
import { WebhookController } from './webhook.controller';
import { WebhookService } from './webhook.service';

@Module({
  imports: [ConversationsModule],
  controllers: [WebhookController],
  providers: [WebhookService],
})
export class WebhookModule {}
