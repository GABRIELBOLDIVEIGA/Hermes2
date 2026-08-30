import { Controller, Delete, Get, Param } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Controller('scripts')
export class ScriptsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  list() {
    return this.prisma.script.findMany({
      orderBy: { createdAt: 'asc' },
      include: { _count: { select: { lines: true, conversations: true } } },
    });
  }

  @Get(':id')
  get(@Param('id') id: string) {
    return this.prisma.script.findUnique({
      where: { id },
      include: { lines: { orderBy: { index: 'asc' } } },
    });
  }

  @Delete(':id')
  async remove(@Param('id') id: string) {
    await this.prisma.script.delete({ where: { id } });
    return { ok: true };
  }
}
