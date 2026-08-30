import { Body, Controller, Headers, HttpCode, Logger, Post, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'crypto';
import { WahaWebhookEvent, WebhookService } from './webhook.service';

@Controller('webhooks')
export class WebhookController {
  private readonly logger = new Logger(WebhookController.name);

  constructor(
    private readonly webhooks: WebhookService,
    private readonly config: ConfigService,
  ) {}

  @Post('waha')
  @HttpCode(200)
  async waha(
    @Body() body: WahaWebhookEvent,
    @Headers('x-webhook-hmac') hmac?: string,
    @Headers('x-webhook-hmac-algorithm') algorithm?: string,
  ) {
    this.verifySignature(body, hmac, algorithm);
    const result = await this.webhooks.handle(body);
    return { ok: true, ...result };
  }

  /**
   * O WAHA assina o corpo com HMAC quando `config.webhooks[].hmac.key` esta setado.
   * Sem segredo configurado, a verificacao e pulada (util em dev).
   */
  private verifySignature(body: unknown, hmac?: string, algorithm = 'sha512') {
    const secret = this.config.get<string>('WEBHOOK_SECRET');
    if (!secret) return;
    if (!hmac) throw new UnauthorizedException('assinatura ausente');

    const expected = crypto
      .createHmac(algorithm || 'sha512', secret)
      .update(JSON.stringify(body))
      .digest('hex');

    const a = Buffer.from(expected);
    const b = Buffer.from(hmac);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      throw new UnauthorizedException('assinatura invalida');
    }
  }
}
