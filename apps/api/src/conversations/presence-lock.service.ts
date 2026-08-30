import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import { randomBytes } from 'crypto';

/**
 * Exclusao mutua da PRESENCA de cada sessao.
 *
 * No WhatsApp, "digitando..." e o recibo de leitura sao globais por conta, nao
 * por conversa: se a sessao digita para B e para C ao mesmo tempo, os dois veem
 * o mesmo numero digitando simultaneamente — assinatura clara de automacao.
 * Por isso todo bloco que toca a presenca (sendSeen -> startTyping -> sendText)
 * roda com este lock, e uma sessao so aparece ativa em uma conversa por vez.
 */
@Injectable()
export class PresenceLockService implements OnModuleDestroy {
  private readonly logger = new Logger(PresenceLockService.name);
  private readonly redis: Redis;

  constructor(config: ConfigService) {
    this.redis = new Redis({
      host: config.get<string>('REDIS_HOST', 'localhost'),
      port: Number(config.get<string>('REDIS_PORT', '6379')),
      maxRetriesPerRequest: null,
    });
  }

  private key(sessionId: string) {
    return `hermes2:presence:${sessionId}`;
  }

  /** Devolve o token do lock, ou null se a sessao ja esta ocupada. */
  async acquire(sessionId: string, ttlMs: number): Promise<string | null> {
    const token = randomBytes(12).toString('hex');
    const result = await this.redis.set(this.key(sessionId), token, 'PX', ttlMs, 'NX');
    return result === 'OK' ? token : null;
  }

  /** Libera apenas se o token ainda for o nosso (evita liberar lock de terceiro). */
  async release(sessionId: string, token: string): Promise<void> {
    const script = `
      if redis.call("get", KEYS[1]) == ARGV[1] then
        return redis.call("del", KEYS[1])
      end
      return 0
    `;
    try {
      await this.redis.eval(script, 1, this.key(sessionId), token);
    } catch (err) {
      this.logger.warn(`Falha ao liberar lock de ${sessionId}: ${String(err)}`);
    }
  }

  /**
   * Mantem o lock por mais `ms` sem segurar o worker: e o intervalo humano
   * entre terminar uma conversa e aparecer digitando em outra.
   */
  async holdFor(sessionId: string, token: string, ms: number): Promise<void> {
    const script = `
      if redis.call("get", KEYS[1]) == ARGV[1] then
        return redis.call("pexpire", KEYS[1], ARGV[2])
      end
      return 0
    `;
    try {
      await this.redis.eval(script, 1, this.key(sessionId), token, String(ms));
    } catch (err) {
      this.logger.warn(`Falha ao estender lock de ${sessionId}: ${String(err)}`);
    }
  }

  async onModuleDestroy() {
    await this.redis.quit();
  }
}
