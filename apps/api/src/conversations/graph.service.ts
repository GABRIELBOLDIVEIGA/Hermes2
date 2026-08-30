import { Injectable } from '@nestjs/common';
import { ConversationStatus, MessageStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export type EdgeStatus = 'ACTIVE' | 'PENDING' | 'COMPLETED';

export interface GraphNode {
  id: string;
  name: string;
  label?: string;
  status: string;
  enabled: boolean;
  /** minutos restantes de aquecimento, ou null se ja esta pronta */
  warmupRemaining: number | null;
  degree: number;
}

export interface GraphEdge {
  a: string;
  b: string;
  status: EdgeStatus;
  /** mensagens efetivamente entregues entre as duas sessoes */
  turns: number;
  conversations: number;
  lastMessageAt: string | null;
}

@Injectable()
export class GraphService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Grafo de quem conversa com quem. Um par vira uma aresta unica, somando
   * todas as conversas que ja existiram entre as duas sessoes.
   */
  async build(): Promise<{ nodes: GraphNode[]; edges: GraphEdge[] }> {
    const sessions = await this.prisma.session.findMany({ orderBy: { name: 'asc' } });

    const conversations = await this.prisma.conversation.findMany({
      select: { id: true, sessionAId: true, sessionBId: true, status: true, lastMessageAt: true },
    });

    // turnos reais = mensagens SENT; RECEIVED e a copia registrada no destinatario
    const sentPerConversation = await this.prisma.message.groupBy({
      by: ['conversationId'],
      where: { status: MessageStatus.SENT, conversationId: { not: null } },
      _count: { _all: true },
    });
    const sentBy = new Map(sentPerConversation.map((r) => [r.conversationId, r._count._all]));

    const edges = new Map<string, GraphEdge>();
    for (const c of conversations) {
      const [a, b] = [c.sessionAId, c.sessionBId].sort();
      const key = `${a}:${b}`;
      const turns = sentBy.get(c.id) ?? 0;

      const existing = edges.get(key);
      if (!existing) {
        edges.set(key, {
          a,
          b,
          status: this.edgeStatus(c.status, turns),
          turns,
          conversations: 1,
          lastMessageAt: c.lastMessageAt?.toISOString() ?? null,
        });
        continue;
      }

      existing.turns += turns;
      existing.conversations += 1;
      // ACTIVE domina: basta uma conversa em andamento para o par estar ativo
      const status = this.edgeStatus(c.status, turns);
      if (status === 'ACTIVE' || (status === 'PENDING' && existing.status === 'COMPLETED')) {
        existing.status = status;
      }
      if (c.lastMessageAt && (!existing.lastMessageAt || c.lastMessageAt.toISOString() > existing.lastMessageAt)) {
        existing.lastMessageAt = c.lastMessageAt.toISOString();
      }
    }

    const degree = new Map<string, number>();
    for (const edge of edges.values()) {
      if (edge.status === 'COMPLETED') continue;
      degree.set(edge.a, (degree.get(edge.a) ?? 0) + 1);
      degree.set(edge.b, (degree.get(edge.b) ?? 0) + 1);
    }

    const now = Date.now();
    const nodes: GraphNode[] = sessions.map((s) => ({
      id: s.id,
      name: s.name,
      label: s.label ?? undefined,
      status: s.status,
      enabled: s.enabled,
      warmupRemaining:
        s.warmupUntil && s.warmupUntil.getTime() > now
          ? Math.ceil((s.warmupUntil.getTime() - now) / 60_000)
          : null,
      degree: degree.get(s.id) ?? 0,
    }));

    return { nodes, edges: [...edges.values()] };
  }

  /** Conversa aberta que ainda nao trocou mensagem aparece como PENDING. */
  private edgeStatus(status: ConversationStatus, turns: number): EdgeStatus {
    if (status !== ConversationStatus.ACTIVE) return 'COMPLETED';
    return turns > 0 ? 'ACTIVE' : 'PENDING';
  }
}
