import { HttpException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios, { AxiosInstance } from 'axios';

export interface WahaSessionInfo {
  name: string;
  status: string;
  me?: { id: string; pushName?: string; lid?: string } | null;
}

/**
 * Cliente da API do WAHA (engine GOWS, 2026.7.2).
 */
@Injectable()
export class WahaService {
  private readonly logger = new Logger(WahaService.name);
  private readonly http: AxiosInstance;
  private readonly webhookUrl: string;
  private readonly webhookSecret: string;
  private readonly mediaBaseUrl: string;

  constructor(private readonly config: ConfigService) {
    this.http = axios.create({
      baseURL: this.config.get<string>('WAHA_BASE_URL', 'http://localhost:3000'),
      timeout: 30_000,
      headers: { 'X-Api-Key': this.config.get<string>('WAHA_API_KEY', '') },
    });
    this.webhookUrl = this.config.get<string>('PUBLIC_WEBHOOK_URL', '');
    this.webhookSecret = this.config.get<string>('WEBHOOK_SECRET', '');
    // de onde o WAHA baixa as midias da galeria (host da propria API)
    this.mediaBaseUrl = this.config.get<string>('MEDIA_PUBLIC_URL', 'http://api:3333');
  }

  private wrap(err: unknown, action: string): never {
    const message = axios.isAxiosError(err)
      ? `${action} falhou: ${err.response?.status} ${JSON.stringify(err.response?.data ?? err.message)}`
      : `${action} falhou: ${String(err)}`;
    this.logger.error(message);
    throw new HttpException(message, axios.isAxiosError(err) ? (err.response?.status ?? 502) : 502);
  }

  /** Cria a sessao ja com o webhook apontando para este backend. */
  async createSession(name: string): Promise<WahaSessionInfo> {
    try {
      const { data } = await this.http.post('/api/sessions', {
        name,
        start: true,
        config: {
          webhooks: [
            {
              url: this.webhookUrl,
              events: ['session.status', 'message'],
              hmac: this.webhookSecret ? { key: this.webhookSecret } : undefined,
              retries: { delaySeconds: 2, attempts: 5 },
            },
          ],
        },
      });
      return data;
    } catch (err) {
      // sessao ja existente: apenas reaproveita
      if (axios.isAxiosError(err) && err.response?.status === 422) {
        return this.getSession(name);
      }
      this.wrap(err, `criar sessao ${name}`);
    }
  }

  async startSession(name: string): Promise<void> {
    try {
      await this.http.post(`/api/sessions/${encodeURIComponent(name)}/start`);
    } catch (err) {
      this.wrap(err, `iniciar sessao ${name}`);
    }
  }

  async stopSession(name: string): Promise<void> {
    try {
      await this.http.post(`/api/sessions/${encodeURIComponent(name)}/stop`);
    } catch (err) {
      this.wrap(err, `parar sessao ${name}`);
    }
  }

  async deleteSession(name: string): Promise<void> {
    try {
      await this.http.delete(`/api/sessions/${encodeURIComponent(name)}`);
    } catch (err) {
      this.wrap(err, `remover sessao ${name}`);
    }
  }

  async getSession(name: string): Promise<WahaSessionInfo> {
    try {
      const { data } = await this.http.get(`/api/sessions/${encodeURIComponent(name)}`);
      return data;
    } catch (err) {
      this.wrap(err, `consultar sessao ${name}`);
    }
  }

  async listSessions(): Promise<WahaSessionInfo[]> {
    try {
      const { data } = await this.http.get('/api/sessions?all=true');
      return data;
    } catch (err) {
      this.wrap(err, 'listar sessoes');
    }
  }

  /** QR code em base64 para parear o numero. */
  async getQrCode(name: string): Promise<string> {
    try {
      const { data } = await this.http.get(`/api/${encodeURIComponent(name)}/auth/qr`, {
        params: { format: 'image' },
        responseType: 'arraybuffer',
      });
      return `data:image/png;base64,${Buffer.from(data).toString('base64')}`;
    } catch (err) {
      this.wrap(err, `obter QR da sessao ${name}`);
    }
  }

  /**
   * Envia imagem ou video mp4. O WAHA baixa o arquivo pela URL, entao ela
   * precisa ser alcancavel de dentro da rede do compose (MEDIA_PUBLIC_URL).
   */
  async sendMedia(
    session: string,
    chatId: string,
    media: { name: string; type: 'image' | 'video'; mimetype: string },
    caption?: string,
  ): Promise<{ id?: string }> {
    const endpoint = media.type === 'video' ? '/api/sendVideo' : '/api/sendImage';
    try {
      const { data } = await this.http.post(endpoint, {
        session,
        chatId,
        caption,
        file: {
          mimetype: media.mimetype,
          filename: media.name,
          url: `${this.mediaBaseUrl}/media/${media.name}`,
        },
      });
      return { id: data?.id?._serialized ?? data?.id ?? undefined };
    } catch (err) {
      this.wrap(err, `enviar midia ${media.name} por ${session}`);
    }
  }

  async sendText(session: string, chatId: string, text: string): Promise<{ id?: string }> {
    try {
      const { data } = await this.http.post('/api/sendText', { session, chatId, text });
      return { id: data?.id?._serialized ?? data?.id ?? undefined };
    } catch (err) {
      this.wrap(err, `enviar mensagem por ${session}`);
    }
  }
}
