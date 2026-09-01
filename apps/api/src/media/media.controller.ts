import {
  BadRequestException,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { MediaService } from './media.service';

const MAX_BYTES = 100 * 1024 * 1024;

@Controller('media')
export class MediaController {
  constructor(private readonly media: MediaService) {}

  @Get()
  list() {
    return this.media.list();
  }

  @Post()
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_BYTES } }))
  upload(@UploadedFile() file: { originalname: string; mimetype: string; buffer: Buffer }) {
    if (!file) throw new BadRequestException('envie o arquivo no campo "file"');
    return this.media.save(file);
  }

  @Delete(':name')
  remove(@Param('name') name: string) {
    return this.media.remove(name);
  }
}
