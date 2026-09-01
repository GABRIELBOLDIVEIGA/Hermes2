import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import { ConversationStatus, MessageStatus, Prisma, Session, SessionStatus } from '@prisma/client';
import { Queue } from 'bullmq';
import { DateTime } from 'luxon';
import { randomInt, randomOf, shuffle } from '../common/random';
import { canSendMedia, effectiveDailyLimit } from '../common/ramp';
import { clampToWindow, isInsideWindow } from '../common/time-window';
import { MediaService } from '../media/media.service';
import { PrismaService } from '../prisma/prisma.service';
import { PresenceLockService } from './presence-lock.service';
import { WahaService } from '../waha/waha.service';
import { MESSAGES_QUEUE, SEND_TURN_JOB, SendTurnJobData } from './queue.constants';

/** Teto de adiamentos por presenca ocupada antes de desistir do turno. */
const MAX_DEFERRALS = 20;

@Injectable()
export class ConversationsService {
  private readonly logger = new Logger(ConversationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly waha: WahaService,
    private readonly media: MediaService,
    private readonly presence: PresenceLockService,
    @InjectQueue(MESSAGES_QUEUE) private readonly queue: Queue<SendTurnJobData>,
  ) {}

  // ------------------------------------------------------------- elegibilidade

  /**
   * Uma sessao so participa (enviando OU recebendo) quando esta conectada,
   * habilitada e ja passou do periodo de aquecimento inicial.
   */
  isEligible(session: Session, at: Date = new Date()): boolean {
    if (!session.enabled) return false;
    if (session.status !== SessionStatus.WORKING) return false;
    if (session.warmupUntil && session.warmupUntil.getTime() > at.getTime()) return false;
    return true;
  }

  /** Define o periodo de aquecimento quando a sessao acabou de conectar. */
  async markConnected(session: Session): Promise<Session> {
    if (session.status === SessionStatus.WORKING && session.warmupUntil) return session;

    const minutes = randomInt(session.warmupMinMinutes, session.warmupMaxMinutes);
    const warmupUntil = new Date(Date.now() + minutes * 60_000);
    this.logger.log(
      `Sessao ${session.name} conectada; aquecimento de ${minutes} min (ate ${warmupUntil.toISOString()})`,
    );
    return this.prisma.session.update({
      where: { id: session.id },
      data: {
        status: SessionStatus.WORKING,
        connectedAt: new Date(),
        // so na primeira vez: reconectar nao rejuvenesce o chip
        firstConnectedAt: session.firstConnectedAt ?? new Date(),
        warmupUntil,
      },
    });
  }

  private async sentTodayCount(session: Session, at: Date): Promise<number> {
    const dayStart = DateTime.fromJSDate(at, { zone: session.timezone }).startOf('day').toJSDate();
    return this.prisma.message.count({
      where: { fromSessionId: session.id, status: MessageStatus.SENT, sentAt: { gte: dayStart } },
    });
  }

  // ---------------------------------------------------------------- agendamento

  /**
   * Quando a sessao `speaker` deve falar: atraso aleatorio dentro da janela de
   * resposta configurada, depois empurrado para dentro da janela de horario.
   */
  private computeSendAt(speaker: Session, from: Date = new Date()): Date {
    const delayMinutes = randomInt(speaker.replyMinMinutes, speaker.replyMaxMinutes);
    const raw = new Date(from.getTime() + delayMinutes * 60_000);
    // fora da janela: joga para a abertura seguinte, com jitter de ate 45 min
    return clampToWindow(speaker, raw, 45, randomInt);
  }

  /**
   * Agenda o proximo turno da conversa. Idempotente: se ja existe uma mensagem
   * SCHEDULED nessa conversa, nao agenda outra.
   */
  async scheduleNextTurn(conversationId: string, from: Date = new Date()): Promise<void> {
    const conversation = await this.prisma.conversation.findUnique({
      where: { id: conversationId },
      include: { script: { include: { lines: true } }, sessionA: true, sessionB: true },
    });
    if (!conversation || conversation.status !== ConversationStatus.ACTIVE) return;

    const lines = [...conversation.script.lines].sort((a, b) => a.index - b.index);
    if (conversation.cursor >= lines.length) {
      await this.prisma.conversation.update({
        where: { id: conversation.id },
        data: { status: ConversationStatus.COMPLETED },
      });
      this.logger.log(`Conversa ${conversation.id} concluida (roteiro terminou)`);
      return;
    }

    // quem fala vem da propria linha: falas longas viram varias mensagens
    // seguidas do mesmo interlocutor, entao nao da para alternar por indice
    const speakerIsA = lines[conversation.cursor].speaker === 0;
    const speaker = speakerIsA ? conversation.sessionA : conversation.sessionB;
    const listener = speakerIsA ? conversation.sessionB : conversation.sessionA;

    if (!this.isEligible(speaker, from) || !this.isEligible(listener, from)) {
      this.logger.debug(`Turno de ${speaker.name} nao agendado: par ainda nao elegivel`);
      return;
    }

    const pending = await this.prisma.message.findFirst({
      where: { conversationId: conversation.id, status: MessageStatus.SCHEDULED },
    });
    if (pending) return;

    const sendAt = this.computeSendAt(speaker, from);
    const line = lines[conversation.cursor];

    const message = await this.prisma.message.create({
      data: {
        conversationId: conversation.id,
        fromSessionId: speaker.id,
        toSessionId: listener.id,
        text: line.text,
        status: MessageStatus.SCHEDULED,
        scheduledFor: sendAt,
      },
    });

    const delay = Math.max(0, sendAt.getTime() - Date.now());
    await this.queue.add(
      SEND_TURN_JOB,
      { conversationId: conversation.id, expectedCursor: conversation.cursor, messageId: message.id },
      {
        delay,
        attempts: 3,
        backoff: { type: 'exponential', delay: 30_000 },
        removeOnComplete: 500,
        removeOnFail: 1000,
      },
    );

    this.logger.log(
      `Agendado ${speaker.name} -> ${listener.name} em ${Math.round(delay / 60_000)} min (${sendAt.toISOString()})`,
    );
  }

  // --------------------------------------------------------------------- envio

  /** Executado pelo worker quando o atraso expira. */
  async executeTurn(data: SendTurnJobData): Promise<void> {
    const conversation = await this.prisma.conversation.findUnique({
      where: { id: data.conversationId },
      include: { script: { include: { lines: true } }, sessionA: true, sessionB: true },
    });
    const message = await this.prisma.message.findUnique({ where: { id: data.messageId } });

    if (!conversation || !message) return;
    if (message.status !== MessageStatus.SCHEDULED) return;

    if (conversation.status !== ConversationStatus.ACTIVE || conversation.cursor !== data.expectedCursor) {
      await this.abortMessage(message.id, 'turno obsoleto');
      return;
    }

    const speakerIsA = message.fromSessionId === conversation.sessionAId;
    const speaker = speakerIsA ? conversation.sessionA : conversation.sessionB;
    const listener = speakerIsA ? conversation.sessionB : conversation.sessionA;
    const now = new Date();

    // revalida tudo no envio: o estado pode ter mudado durante a espera
    if (!this.isEligible(speaker, now) || !this.isEligible(listener, now)) {
      await this.abortMessage(message.id, 'par deixou de ser elegivel');
      return;
    }
    if (!listener.chatId) {
      await this.abortMessage(message.id, 'destinatario sem chatId');
      return;
    }
    if (!isInsideWindow(speaker, now)) {
      await this.rescheduleMessage(message.id, speaker, conversation.id, data.expectedCursor, 'fora da janela');
      return;
    }
    if ((await this.sentTodayCount(speaker, now)) >= effectiveDailyLimit(speaker, now)) {
      await this.rescheduleMessage(message.id, speaker, conversation.id, data.expectedCursor, 'limite diario', { nextDay: true });
      return;
    }

    // Pausa antes de enviar, proporcional ao texto. E so espera local: nao
    // emitimos "digitando..." nem recibo de leitura (sinais de presenca que
    // saem da conta inteira e denunciam automacao).
    const pauseMs = Math.min(12_000, Math.max(1_500, message.text.length * 55));

    // A conta so participa de uma conversa por vez, mesmo sem sinal de presenca.
    const lockTtl = pauseMs + 45_000;
    const token = await this.presence.acquire(speaker.id, lockTtl);
    if (!token) {
      await this.deferTurn(message, speaker, conversation.id, data.expectedCursor);
      return;
    }

    try {
      const result = await this.pauseAndSend(speaker, listener, message.text, pauseMs);
      await this.prisma.message.update({
        where: { id: message.id },
        data: { status: MessageStatus.SENT, sentAt: new Date(), wahaMessageId: result?.id ?? null },
      });

      // Falas longas viraram varias mensagens seguidas do mesmo interlocutor.
      // Elas saem na MESMA janela de presenca: sair do lock entre elas deixaria
      // outra conversa se intrometer no meio da fala.
      const lines = [...conversation.script.lines].sort((a, b) => a.index - b.index);
      const speakerIndex = lines[conversation.cursor].speaker;
      let cursor = conversation.cursor + 1;
      let sentInBurst = 1;

      while (cursor < lines.length && lines[cursor].speaker === speakerIndex) {
        const sentToday = await this.sentTodayCount(speaker, new Date());
        if (sentToday >= effectiveDailyLimit(speaker)) break;

        // pausa curta entre mensagens da mesma fala
        await new Promise((resolve) => setTimeout(resolve, randomInt(1_200, 4_000)));

        const text = lines[cursor].text;
        const extraPause = Math.min(12_000, Math.max(1_500, text.length * 55));
        await this.presence.holdFor(speaker.id, token, extraPause + 45_000);

        const extra = await this.pauseAndSend(speaker, listener, text, extraPause);
        await this.prisma.message.create({
          data: {
            conversationId: conversation.id,
            fromSessionId: speaker.id,
            toSessionId: listener.id,
            text,
            status: MessageStatus.SENT,
            wahaMessageId: extra?.id ?? null,
            sentAt: new Date(),
          },
        });
        cursor++;
        sentInBurst++;
      }

      // fecha a fala com uma foto/video da galeria de vez em quando: trafego
      // so de texto e um padrao facil de marcar
      if (await this.maybeSendMedia(speaker, listener, conversation.id, token)) sentInBurst++;

      const nextSpeaker =
        cursor < lines.length && lines[cursor].speaker === 0 ? conversation.sessionAId : conversation.sessionBId;

      await this.prisma.conversation.update({
        where: { id: conversation.id },
        data: {
          cursor,
          nextSpeakerId: cursor < lines.length ? nextSpeaker : conversation.nextSpeakerId,
          lastMessageAt: new Date(),
          ...(cursor >= lines.length ? { status: ConversationStatus.COMPLETED } : {}),
        },
      });

      this.logger.log(
        `Enviado ${speaker.name} -> ${listener.name} [${cursor}/${lines.length}]` +
          (sentInBurst > 1 ? ` (${sentInBurst} mensagens seguidas)` : ''),
      );

      // segura a presenca mais um pouco: ninguem sai de uma conversa e aparece
      // digitando em outra no mesmo segundo
      await this.presence.holdFor(speaker.id, token, randomInt(5_000, 20_000));
    } catch (err) {
      await this.presence.release(speaker.id, token);
      await this.prisma.message.update({
        where: { id: message.id },
        data: { status: MessageStatus.FAILED, error: String(err) },
      });
      throw err;
    }
  }

  /**
   * Sorteia (mediaChancePercent) e envia uma midia da galeria como remate da
   * fala. Roda dentro do lock de presenca do falante e conta no limite diario.
   * Falha aqui nao derruba o turno: o texto ja foi entregue.
   */
  private async maybeSendMedia(
    speaker: Session,
    listener: Session,
    conversationId: string,
    token: string,
  ): Promise<boolean> {
    if (speaker.mediaChancePercent <= 0) return false;
    // idade antes da probabilidade: chip novo nao manda midia nem com sorte alta
    if (!canSendMedia(speaker)) return false;
    if (randomInt(1, 100) > speaker.mediaChancePercent) return false;
    if ((await this.sentTodayCount(speaker, new Date())) >= effectiveDailyLimit(speaker)) return false;

    const item = await this.media.pickRandom();
    if (!item) return false;

    try {
      // upload de video demora; o lock precisa cobrir a subida inteira
      await this.presence.holdFor(speaker.id, token, 120_000);
      await new Promise((resolve) => setTimeout(resolve, randomInt(1_500, 5_000)));

      const result = await this.waha.sendMedia(speaker.name, listener.chatId, item);
      await this.prisma.message.create({
        data: {
          conversationId,
          fromSessionId: speaker.id,
          toSessionId: listener.id,
          text: '',
          mediaName: item.name,
          mediaType: item.type,
          status: MessageStatus.SENT,
          wahaMessageId: result?.id ?? null,
          sentAt: new Date(),
        },
      });
      this.logger.log(`Midia ${item.name} enviada ${speaker.name} -> ${listener.name}`);
      return true;
    } catch (err) {
      this.logger.warn(`Midia nao enviada por ${speaker.name}: ${String(err)}`);
      await this.prisma.message.create({
        data: {
          conversationId,
          fromSessionId: speaker.id,
          toSessionId: listener.id,
          text: '',
          mediaName: item.name,
          mediaType: item.type,
          status: MessageStatus.FAILED,
          error: String(err),
        },
      });
      return false;
    }
  }

  /**
   * A sessao esta ocupada em outra conversa: adia o turno alguns minutos em vez
   * de descartar. O teto de adiamentos evita ficar girando para sempre.
   */
  private async deferTurn(
    message: { id: string; deferrals: number },
    speaker: Session,
    conversationId: string,
    cursor: number,
  ) {
    if (message.deferrals >= MAX_DEFERRALS) {
      await this.abortMessage(message.id, `adiado ${MAX_DEFERRALS} vezes por presenca ocupada`);
      return;
    }
    await this.prisma.message.update({
      where: { id: message.id },
      data: { deferrals: { increment: 1 } },
    });
    await this.rescheduleMessage(message.id, speaker, conversationId, cursor, 'sessao ocupada em outra conversa', {
      delayMs: randomInt(45_000, 210_000),
    });
  }

  /** Espera o tempo indicado e envia. Sempre chamado com o lock de presenca. */
  private async pauseAndSend(
    speaker: Session,
    listener: Session,
    text: string,
    pauseMs: number,
  ): Promise<{ id?: string }> {
    await new Promise((resolve) => setTimeout(resolve, pauseMs));
    return this.waha.sendText(speaker.name, listener.chatId, text);
  }

  private async abortMessage(messageId: string, reason: string) {
    this.logger.warn(`Turno cancelado: ${reason}`);
    await this.prisma.message.update({
      where: { id: messageId },
      data: { status: MessageStatus.FAILED, error: reason },
    });
  }

  private async rescheduleMessage(
    messageId: string,
    speaker: Session,
    conversationId: string,
    cursor: number,
    reason: string,
    options: { nextDay?: boolean; delayMs?: number } = {},
  ) {
    const base = options.nextDay
      ? DateTime.fromJSDate(new Date(), { zone: speaker.timezone }).plus({ days: 1 }).startOf('day').toJSDate()
      : new Date(Date.now() + (options.delayMs ?? 0));
    const sendAt = clampToWindow(speaker, base, 45, randomInt);

    await this.prisma.message.update({ where: { id: messageId }, data: { scheduledFor: sendAt } });
    await this.queue.add(
      SEND_TURN_JOB,
      { conversationId, expectedCursor: cursor, messageId },
      { delay: Math.max(0, sendAt.getTime() - Date.now()), removeOnComplete: 500, removeOnFail: 1000 },
    );
    this.logger.log(`Turno de ${speaker.name} reagendado para ${sendAt.toISOString()} (${reason})`);
  }

  // ----------------------------------------------------------------- pareamento

  /**
   * Escolhe o roteiro da proxima conversa evitando repeticao visivel: nunca um
   * que esse par ja encenou, nem um que qualquer das duas sessoes esteja
   * usando agora com outro contato. Sem isso o sorteio uniforme faz o mesmo
   * dialogo reaparecer no mesmo chat e a mesma sessao mandar falas identicas
   * para contatos diferentes.
   *
   * Quando o acervo se esgota nao ha como nao repetir: cai para o menos usado
   * pelo par, ainda descartando o que esta em uso ao vivo.
   */
  private async pickScript(sessionAId: string, sessionBId: string): Promise<string | null> {
    const scripts = await this.prisma.script.findMany({ select: { id: true } });
    if (!scripts.length) return null;

    const pairHistory = await this.prisma.conversation.findMany({
      where: {
        OR: [
          { sessionAId, sessionBId },
          { sessionAId: sessionBId, sessionBId: sessionAId },
        ],
      },
      select: { scriptId: true },
    });
    const liveElsewhere = await this.prisma.conversation.findMany({
      where: {
        status: ConversationStatus.ACTIVE,
        OR: [
          { sessionAId: { in: [sessionAId, sessionBId] } },
          { sessionBId: { in: [sessionAId, sessionBId] } },
        ],
      },
      select: { scriptId: true },
    });

    const usedByPair = new Map<string, number>();
    for (const c of pairHistory) usedByPair.set(c.scriptId, (usedByPair.get(c.scriptId) ?? 0) + 1);
    const inUse = new Set(liveElsewhere.map((c) => c.scriptId));

    const free = scripts.filter((s) => !inUse.has(s.id));
    const fresh = free.filter((s) => !usedByPair.has(s.id));
    if (fresh.length) return randomOf(fresh)!.id;

    // acervo esgotado para esse par: reencena o que ele viu menos vezes
    const pool = free.length ? free : scripts;
    const fewest = Math.min(...pool.map((s) => usedByPair.get(s.id) ?? 0));
    const leastUsed = pool.filter((s) => (usedByPair.get(s.id) ?? 0) === fewest);
    this.logger.warn(
      `Roteiros ineditos esgotados para o par; reusando um ja visto ${fewest}x` +
        (free.length ? '' : ' (todos em uso ao vivo)'),
    );
    return randomOf(leastUsed)!.id;
  }

  /** Abre uma conversa entre duas sessoes, sorteando um roteiro. */
  async startConversation(sessionAId: string, sessionBId: string): Promise<string | null> {
    const scriptId = await this.pickScript(sessionAId, sessionBId);
    if (!scriptId) {
      this.logger.warn('Nenhum roteiro cadastrado; rode o seed do shrek.txt');
      return null;
    }

    const conversation = await this.prisma.conversation.create({
      data: {
        sessionAId,
        sessionBId,
        scriptId,
        cursor: 0,
        nextSpeakerId: sessionAId,
        status: ConversationStatus.ACTIVE,
      },
    });
    await this.scheduleNextTurn(conversation.id);
    return conversation.id;
  }

  /**
   * Sorteia pares elegiveis e abre novas conversas. Uma sessao participa de no
   * maximo uma conversa ativa por vez.
   */
  async rotatePairs(maxNewConversations = 3): Promise<number> {
    const now = new Date();
    const sessions = (await this.prisma.session.findMany({ where: { enabled: true } })).filter(
      (s) => this.isEligible(s, now) && isInsideWindow(s, now) && !!s.chatId,
    );
    if (sessions.length < 2) return 0;

    const active = await this.prisma.conversation.findMany({
      where: { status: ConversationStatus.ACTIVE },
      select: { sessionAId: true, sessionBId: true },
    });

    const pairKey = (a: string, b: string) => [a, b].sort().join(':');
    const openCount = new Map<string, number>();
    const activePairs = new Set<string>();
    for (const c of active) {
      openCount.set(c.sessionAId, (openCount.get(c.sessionAId) ?? 0) + 1);
      openCount.set(c.sessionBId, (openCount.get(c.sessionBId) ?? 0) + 1);
      activePairs.add(pairKey(c.sessionAId, c.sessionBId));
    }

    // uma sessao pode manter varias conversas abertas; o que nunca se sobrepoe
    // e a presenca dela, serializada pelo lock na hora do envio
    const hasRoom = (s: Session) => (openCount.get(s.id) ?? 0) < s.maxConcurrentConversations;
    const candidates = shuffle(sessions.filter(hasRoom));
    let created = 0;

    for (let i = 0; i < candidates.length && created < maxNewConversations; i++) {
      const a = candidates[i];
      if (!hasRoom(a)) continue;

      for (let j = i + 1; j < candidates.length; j++) {
        const b = candidates[j];
        if (!hasRoom(b)) continue;
        // um par so mantem uma conversa por vez, senao vira enxurrada no mesmo chat
        if (activePairs.has(pairKey(a.id, b.id))) continue;

        const id = await this.startConversation(a.id, b.id);
        if (id) {
          openCount.set(a.id, (openCount.get(a.id) ?? 0) + 1);
          openCount.set(b.id, (openCount.get(b.id) ?? 0) + 1);
          activePairs.add(pairKey(a.id, b.id));
          created++;
        }
        break;
      }
    }

    if (created) this.logger.log(`Pareamento: ${created} nova(s) conversa(s)`);
    return created;
  }

  /**
   * Retoma turnos que ficaram parados — ex.: a sessao estava em aquecimento ou
   * fora da janela quando o gatilho chegou.
   */
  async resumeStalledConversations(): Promise<void> {
    const stalled = await this.prisma.conversation.findMany({
      where: { status: ConversationStatus.ACTIVE, messages: { none: { status: MessageStatus.SCHEDULED } } },
      select: { id: true },
      take: 50,
    });
    for (const c of stalled) await this.scheduleNextTurn(c.id);
  }
}
