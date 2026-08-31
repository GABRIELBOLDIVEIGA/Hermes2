import { Injectable, Logger } from '@nestjs/common';
import { ConversationStatus, MessageStatus, SessionStatus } from '@prisma/client';
import { ConversationsService } from '../conversations/conversations.service';
import { PrismaService } from '../prisma/prisma.service';
import { WahaService } from '../waha/waha.service';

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
    me?: { id?: string; pushName?: string; lid?: string };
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
    private readonly waha: WahaService,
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
      // O evento session.status traz apenas {name, status} — o numero proprio
      // precisa ser buscado na API. Sem ele a sessao fica sem chatId e o
      // pareamento a ignora para sempre.
      await this.captureIdentity(session.id, event.session, event.payload?.me);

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

  /**
   * Grava numero, chatId e LID da sessao. Prefere o que veio no evento e cai
   * para a API do WAHA quando o evento nao traz (que e o caso de session.status).
   */
  private async captureIdentity(sessionId: string, sessionName: string, me?: { id?: string; lid?: string }) {
    let identity = me;
    if (!identity?.id) {
      try {
        const info = await this.waha.getSession(sessionName);
        identity = info.me ?? undefined;
      } catch (err) {
        this.logger.warn(`Nao foi possivel obter o numero de ${sessionName}: ${String(err)}`);
        return;
      }
    }
    if (!identity?.id) {
      this.logger.warn(`Sessao ${sessionName} conectou sem numero; pareamento vai ignora-la`);
      return;
    }

    const phone = identity.id.split('@')[0].split(':')[0];
    await this.prisma.session.update({
      where: { id: sessionId },
      data: {
        phone,
        chatId: `${phone}@c.us`,
        lid: identity.lid ? identity.lid.split('@')[0].split(':')[0] : null,
      },
    });
    this.logger.log(`Sessao ${sessionName} identificada: ${phone}${identity.lid ? ` (lid ${identity.lid})` : ''}`);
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

    // o GOWS pode enderecar por numero (@c.us) ou por LID (@lid); os dois
    // precisam resolver para a mesma sessao, senao ela vira "estranho" e e ignorada
    const senderId = from.split('@')[0].split(':')[0];
    const sender = await this.prisma.session.findFirst({
      where: { OR: [{ phone: senderId }, { chatId: `${senderId}@c.us` }, { lid: senderId }] },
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
