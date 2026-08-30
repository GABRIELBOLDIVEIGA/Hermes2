import { Injectable, Logger } from '@nestjs/common';
import { ConversationStatus, MessageStatus, SessionStatus } from '@prisma/client';
import { ConversationsService } from '../conversations/conversations.service';
import { PrismaService } from '../prisma/prisma.service';

/** Payload do WAHA (engine GOWS). Apenas os campos que usamos. */
export interface WahaWebhookEvent {
  event: string;
  session: string;
  payload?: {
    id?: string;
    from?: string;
    to?: string;
    fromMe?: boolean;
    body?: string;
    status?: string;
    me?: { id?: string; pushName?: string };
  };
}

const STATUS_MAP: Record<string, SessionStatus> = {
  STOPPED: SessionStatus.STOPPED,
  STARTING: SessionStatus.STARTING,
  SCAN_QR_CODE: SessionStatus.SCAN_QR_CODE,
  WORKING: SessionStatus.WORKING,
  FAILED: SessionStatus.FAILED,
};

@Injectable()
export class WebhookService {
  private readonly logger = new Logger(WebhookService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly conversations: ConversationsService,
  ) {}

  async handle(event: WahaWebhookEvent): Promise<{ handled: boolean; reason?: string }> {
    switch (event.event) {
      case 'session.status':
        return this.handleStatus(event);
      case 'message':
        return this.handleMessage(event);
      default:
        return { handled: false, reason: `evento ignorado: ${event.event}` };
    }
  }

  // -------------------------------------------------------------------- status

  private async handleStatus(event: WahaWebhookEvent) {
    const session = await this.prisma.session.findUnique({ where: { name: event.session } });
    if (!session) return { handled: false, reason: 'sessao desconhecida' };

    const status = STATUS_MAP[event.payload?.status ?? ''] ?? SessionStatus.STOPPED;

    if (status === SessionStatus.WORKING) {
      // grava o numero proprio da sessao: e o que permite reconhecer as outras
      const meId = event.payload?.me?.id;
      if (meId) {
        const chatId = meId.includes('@') ? meId : `${meId}@c.us`;
        const phone = chatId.split('@')[0].split(':')[0];
        await this.prisma.session.update({
          where: { id: session.id },
          data: { chatId: `${phone}@c.us`, phone },
        });
      }
      const fresh = await this.prisma.session.findUnique({ where: { id: session.id } });
      await this.conversations.markConnected(fresh);
      return { handled: true };
    }

    // desconectou: zera o aquecimento para que reconectar reinicie a espera
    await this.prisma.session.update({
      where: { id: session.id },
      data: { status, warmupUntil: null },
    });
    return { handled: true };
  }

  // ------------------------------------------------------------------ mensagem

  private async handleMessage(event: WahaWebhookEvent) {
    const payload = event.payload ?? {};
    if (payload.fromMe) return { handled: false, reason: 'mensagem propria' };

    const from = payload.from ?? '';
    if (!from || from.endsWith('@g.us') || from.endsWith('@broadcast')) {
      return { handled: false, reason: 'grupo ou broadcast' };
    }

    const receiver = await this.prisma.session.findUnique({ where: { name: event.session } });
    if (!receiver) return { handled: false, reason: 'sessao desconhecida' };

    const senderPhone = from.split('@')[0].split(':')[0];
    const sender = await this.prisma.session.findFirst({
      where: { OR: [{ phone: senderPhone }, { chatId: `${senderPhone}@c.us` }] },
    });

    // REGRA CENTRAL: remetente que nao e uma das nossas sessoes nunca gera resposta.
    if (!sender || sender.id === receiver.id) {
      await this.prisma.ignoredMessage.create({
        data: {
          sessionName: event.session,
          fromChatId: from,
          preview: (payload.body ?? '').slice(0, 500),
        },
      });
      this.logger.debug(`Ignorada: ${from} -> ${event.session} (nao e sessao do sistema)`);
      return { handled: false, reason: 'remetente externo' };
    }

    // registra o recebimento
    const conversation = await this.prisma.conversation.findFirst({
      where: {
        status: ConversationStatus.ACTIVE,
        OR: [
          { sessionAId: sender.id, sessionBId: receiver.id },
          { sessionAId: receiver.id, sessionBId: sender.id },
        ],
      },
      orderBy: { updatedAt: 'desc' },
    });

    await this.prisma.message.create({
      data: {
        conversationId: conversation?.id ?? null,
        fromSessionId: sender.id,
        toSessionId: receiver.id,
        text: payload.body ?? '',
        status: MessageStatus.RECEIVED,
        wahaMessageId: payload.id ?? null,
        sentAt: new Date(),
      },
    });

    if (!conversation) {
      // par conhecido mas sem conversa ativa: nao inventa resposta,
      // o scheduler abrira uma conversa nova na proxima rodada.
      return { handled: false, reason: 'sem conversa ativa' };
    }

    // so responde se for a vez do receptor no roteiro
    if (conversation.nextSpeakerId !== receiver.id) {
      return { handled: false, reason: 'nao e a vez desta sessao' };
    }

    await this.conversations.scheduleNextTurn(conversation.id);
    return { handled: true };
  }
}
