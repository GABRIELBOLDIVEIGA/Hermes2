import { BadRequestException, Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ConversationsService } from './conversations.service';
import { GraphService } from './graph.service';

@Controller('conversations')
export class ConversationsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly conversations: ConversationsService,
    private readonly graph: GraphService,
  ) {}

  @Get()
  list(@Query('status') status?: string) {
    return this.prisma.conversation.findMany({
      where: status ? { status: status as never } : undefined,
      orderBy: { updatedAt: 'desc' },
      take: 100,
      include: {
        sessionA: { select: { id: true, name: true, label: true } },
        sessionB: { select: { id: true, name: true, label: true } },
        script: { select: { id: true, name: true, _count: { select: { lines: true } } } },
        // proximo turno da fila (no maximo um SCHEDULED por conversa)
        messages: {
          where: { status: 'SCHEDULED' },
          orderBy: { scheduledFor: 'asc' },
          take: 1,
          select: { scheduledFor: true, text: true, fromSession: { select: { name: true } } },
        },
      },
    });
  }

  /** Grafo de quem conversa com quem. */
  @Get('graph')
  graphData() {
    return this.graph.build();
  }

  @Get(':id/messages')
  messages(@Param('id') id: string) {
    return this.prisma.message.findMany({
      where: { conversationId: id },
      orderBy: { createdAt: 'asc' },
      include: { fromSession: { select: { name: true } } },
    });
  }

  /** Dispara uma rodada de pareamento manualmente (util para testar). */
  @Post('rotate')
  async rotate() {
    const created = await this.conversations.rotatePairs(3);
    return { created };
  }

  /** Abre uma conversa especifica entre duas sessoes. */
  @Post('start')
  async start(@Body() body: { sessionAId: string; sessionBId: string }) {
    if (!body?.sessionAId || !body?.sessionBId || body.sessionAId === body.sessionBId) {
      throw new BadRequestException('Informe duas sessoes distintas');
    }
    const id = await this.conversations.startConversation(body.sessionAId, body.sessionBId);
    if (!id) throw new BadRequestException('Nao foi possivel abrir a conversa (sem roteiros cadastrados?)');
    return { id };
  }
}
