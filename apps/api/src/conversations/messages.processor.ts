import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { Job } from 'bullmq';
import { ConversationsService } from './conversations.service';
import { MESSAGES_QUEUE, SEND_TURN_JOB, SendTurnJobData } from './queue.constants';

// Cada turno segura o worker durante a leitura e a digitacao (ate ~20s), entao a
// concorrencia precisa folgar bem acima do numero de conversas simultaneas.
// Quem impede sobreposicao real e o lock de presenca, nao este limite.
@Processor(MESSAGES_QUEUE, { concurrency: 30 })
export class MessagesProcessor extends WorkerHost {
  private readonly logger = new Logger(MessagesProcessor.name);

  constructor(private readonly conversations: ConversationsService) {
    super();
  }

  async process(job: Job<SendTurnJobData>): Promise<void> {
    if (job.name !== SEND_TURN_JOB) return;
    try {
      await this.conversations.executeTurn(job.data);
    } catch (err) {
      this.logger.error(`Job ${job.id} falhou: ${String(err)}`);
      throw err;
    }
  }
}
