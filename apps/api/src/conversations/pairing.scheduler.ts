import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { ConversationsService } from './conversations.service';

@Injectable()
export class PairingScheduler {
  private readonly logger = new Logger(PairingScheduler.name);
  private running = false;

  constructor(private readonly conversations: ConversationsService) {}

  /**
   * A cada 5 min: retoma turnos parados e sorteia novos pares.
   * A propria `rotatePairs` filtra janela de horario e aquecimento, entao rodar
   * de madrugada simplesmente nao produz nada.
   */
  @Cron(CronExpression.EVERY_5_MINUTES)
  async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      await this.conversations.resumeStalledConversations();
      await this.conversations.rotatePairs(3);
    } catch (err) {
      this.logger.error(`Falha na rodada de pareamento: ${String(err)}`);
    } finally {
      this.running = false;
    }
  }
}
