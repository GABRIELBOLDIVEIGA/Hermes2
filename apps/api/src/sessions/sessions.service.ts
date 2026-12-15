import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Session, SessionDefaults, SessionStatus } from '@prisma/client';
import { canSendMedia, chipAgeDays, effectiveDailyLimit } from '../common/ramp';
import { randomInt } from '../common/random';
import { PrismaService } from '../prisma/prisma.service';
import { WahaService } from '../waha/waha.service';
import { CreateSessionDto, UpdateSessionDto } from './session.dto';

/** Campos que o modal de padroes edita e que toda sessao nova copia. */
const DEFAULT_FIELDS = [
  'enabled',
  'windowStart',
  'windowEnd',
  'replyMinMinutes',
  'replyMaxMinutes',
  'warmupMinMinutes',
  'warmupMaxMinutes',
  'maxMessagesPerDay',
  'mediaChancePercent',
  'mediaMinAgeDays',
  'rampDays',
] as const;

type Ranges = Pick<Session, 'replyMinMinutes' | 'replyMaxMinutes' | 'warmupMinMinutes' | 'warmupMaxMinutes'>;

/** Valida min <= max com o que vem no dto sobre o valor atual. */
function checkRanges(current: Ranges, dto: UpdateSessionDto) {
  const replyMin = dto.replyMinMinutes ?? current.replyMinMinutes;
  const replyMax = dto.replyMaxMinutes ?? current.replyMaxMinutes;
  if (replyMin > replyMax) throw new BadRequestException('replyMinMinutes deve ser <= replyMaxMinutes');

  const warmupMin = dto.warmupMinMinutes ?? current.warmupMinMinutes;
  const warmupMax = dto.warmupMaxMinutes ?? current.warmupMaxMinutes;
  if (warmupMin > warmupMax) throw new BadRequestException('warmupMinMinutes deve ser <= warmupMaxMinutes');
  return { warmupMin, warmupMax };
}

@Injectable()
export class SessionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly waha: WahaService,
    private readonly config: ConfigService,
  ) {}

  async list() {
    const sessions = await this.prisma.session.findMany({ orderBy: { createdAt: 'asc' } });
    // idade e cota do dia sao derivadas: o painel mostra sem recalcular a regra
    return sessions.map((s) => ({
      ...s,
      chipAgeDays: chipAgeDays(s),
      effectiveDailyLimit: effectiveDailyLimit(s),
      canSendMedia: canSendMedia(s),
    }));
  }

  async get(id: string): Promise<Session> {
    const session = await this.prisma.session.findUnique({ where: { id } });
    if (!session) throw new NotFoundException('Sessao nao encontrada');
    return session;
  }

  async create(dto: CreateSessionDto): Promise<Session> {
    const existing = await this.prisma.session.findUnique({ where: { name: dto.name } });
    if (existing) throw new BadRequestException('Ja existe uma sessao com esse nome');

    const { id: _, ...defaults } = await this.getDefaults();
    const session = await this.prisma.session.create({
      data: {
        ...defaults,
        name: dto.name,
        label: dto.label,
        timezone: this.config.get<string>('DEFAULT_TIMEZONE', 'America/Sao_Paulo'),
      },
    });
    await this.waha.createSession(dto.name);
    return this.prisma.session.update({
      where: { id: session.id },
      data: { status: SessionStatus.STARTING },
    });
  }

  async update(id: string, dto: UpdateSessionDto): Promise<Session> {
    const current = await this.get(id);

    const { warmupMin, warmupMax } = checkRanges(current, dto);

    // mudou o aquecimento de quem ainda esta aquecendo: refaz o prazo a partir da conexao
    const changed = warmupMin !== current.warmupMinMinutes || warmupMax !== current.warmupMaxMinutes;
    const warming = current.connectedAt && current.warmupUntil && current.warmupUntil.getTime() > Date.now();
    const warmupUntil =
      changed && warming
        ? new Date(current.connectedAt!.getTime() + randomInt(warmupMin, warmupMax) * 60_000)
        : undefined;

    return this.prisma.session.update({ where: { id }, data: { ...dto, warmupUntil } });
  }

  /** Linha unica de padroes; nasce com os defaults do schema na primeira leitura. */
  getDefaults(): Promise<SessionDefaults> {
    return this.prisma.sessionDefaults.upsert({ where: { id: 1 }, create: { id: 1 }, update: {} });
  }

  async updateDefaults(dto: UpdateSessionDto): Promise<SessionDefaults> {
    checkRanges(await this.getDefaults(), dto);
    // o dto de sessao tem campos que nao sao padrao (label, timezone...): so passa os do modal
    const data = Object.fromEntries(DEFAULT_FIELDS.filter((k) => dto[k] !== undefined).map((k) => [k, dto[k]])) as Partial<SessionDefaults>;
    return this.prisma.sessionDefaults.update({ where: { id: 1 }, data });
  }

  async start(id: string) {
    const session = await this.get(id);
    await this.waha.startSession(session.name);
    return this.prisma.session.update({ where: { id }, data: { status: SessionStatus.STARTING } });
  }

  async stop(id: string) {
    const session = await this.get(id);
    await this.waha.stopSession(session.name);
    return this.prisma.session.update({
      where: { id },
      data: { status: SessionStatus.STOPPED, warmupUntil: null },
    });
  }

  async remove(id: string) {
    const session = await this.get(id);
    await this.waha.deleteSession(session.name).catch(() => undefined);
    await this.prisma.session.delete({ where: { id } });
    return { ok: true };
  }

  async qr(id: string) {
    const session = await this.get(id);
    return { image: await this.waha.getQrCode(session.name) };
  }

  /** Reconcilia o estado local com o que o WAHA reporta. */
  async syncFromWaha() {
    const remote = await this.waha.listSessions();
    const byName = new Map(remote.map((s) => [s.name, s]));
    const local = await this.prisma.session.findMany();

    for (const session of local) {
      const info = byName.get(session.name);
      if (!info) continue;

      const status = (SessionStatus as never)[info.status] ?? SessionStatus.STOPPED;
      const meId = info.me?.id;
      const phone = meId ? meId.split('@')[0].split(':')[0] : session.phone;
      const lid = (info.me as { lid?: string })?.lid?.split('@')[0].split(':')[0] ?? undefined;

      await this.prisma.session.update({
        where: { id: session.id },
        data: {
          status,
          phone: phone ?? undefined,
          chatId: phone ? `${phone}@c.us` : undefined,
          lid,
          // conectou fora do webhook: inicia o aquecimento agora
          ...(status === SessionStatus.WORKING && !session.warmupUntil
            ? { connectedAt: new Date(), warmupUntil: new Date(Date.now() + session.warmupMinMinutes * 60_000) }
            : {}),
          ...(status !== SessionStatus.WORKING ? { warmupUntil: null } : {}),
        },
      });
    }
    return this.list();
  }
}
