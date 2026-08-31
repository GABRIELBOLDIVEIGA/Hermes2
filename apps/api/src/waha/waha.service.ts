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

  constructor(private readonly config: ConfigService) {
    this.http = axios.create({
      baseURL: this.config.get<string>('WAHA_BASE_URL', 'http://localhost:3000'),
      timeout: 30_000,
      headers: { 'X-Api-Key': this.config.get<string>('WAHA_API_KEY', '') },
    });
    this.webhookUrl = this.config.get<string>('PUBLIC_WEBHOOK_URL', '');
    this.webhookSecret = this.config.get<string>('WEBHOOK_SECRET', '');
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

  async sendSeen(session: string, chatId: string, messageId?: string): Promise<void> {
    try {
      await this.http.post('/api/sendSeen', { session, chatId, messageId });
    } catch {
      /* nao critico */
    }
  }

  async startTyping(session: string, chatId: string): Promise<void> {
    try {
      await this.http.post('/api/startTyping', { session, chatId });
    } catch {
      /* nao critico */
    }
  }

  async stopTyping(session: string, chatId: string): Promise<void> {
    try {
      await this.http.post('/api/stopTyping', { session, chatId });
    } catch {
      /* nao critico */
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
