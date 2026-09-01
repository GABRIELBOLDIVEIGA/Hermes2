import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { existsSync, mkdirSync } from 'fs';
import { readdir, stat, unlink, writeFile } from 'fs/promises';
import { extname, join } from 'path';

// o que a galeria aceita: imagens comuns e video mp4
const ALLOWED: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'video/mp4': '.mp4',
};

export interface MediaItem {
  name: string;
  url: string;
  type: 'image' | 'video';
  size: number;
  uploadedAt: string;
}

@Injectable()
export class MediaService {
  // o diretorio fica fora da imagem (volume) para as midias sobreviverem a rebuilds
  readonly dir = process.env.MEDIA_DIR ?? join(process.cwd(), 'uploads');

  constructor() {
    if (!existsSync(this.dir)) mkdirSync(this.dir, { recursive: true });
  }

  private toItem(name: string, size: number, uploadedAt: Date): MediaItem {
    return {
      name,
      url: `/api/media/${name}`,
      type: extname(name).toLowerCase() === '.mp4' ? 'video' : 'image',
      size,
      uploadedAt: uploadedAt.toISOString(),
    };
  }

  async list(): Promise<MediaItem[]> {
    const names = await readdir(this.dir);
    const items = await Promise.all(
      names.map(async (name) => {
        const info = await stat(join(this.dir, name));
        return info.isFile() ? this.toItem(name, info.size, info.mtime) : null;
      }),
    );
    return items.filter(Boolean).sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
  }

  async save(file: { originalname: string; mimetype: string; buffer: Buffer }): Promise<MediaItem> {
    const ext = ALLOWED[file.mimetype];
    if (!ext) throw new BadRequestException(`tipo nao suportado: ${file.mimetype}`);

    // o nome original vira prefixo legivel; o sufixo aleatorio evita colisao
    const base = file.originalname
      .replace(extname(file.originalname), '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '')
      .slice(0, 40);
    const name = `${base || 'midia'}-${randomBytes(4).toString('hex')}${ext}`;

    await writeFile(join(this.dir, name), file.buffer);
    return this.toItem(name, file.buffer.length, new Date());
  }

  async remove(name: string) {
    // nada de path traversal: so aceitamos o nome gerado por save()
    if (!/^[a-z0-9-]+\.(jpg|png|gif|webp|mp4)$/.test(name)) throw new BadRequestException('nome invalido');
    try {
      await unlink(join(this.dir, name));
    } catch {
      throw new NotFoundException('midia nao encontrada');
    }
    return { ok: true };
  }
}
