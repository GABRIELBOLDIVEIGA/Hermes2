import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { MediaService } from './media/media.service';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  app.enableCors({ origin: true });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  // as midias da galeria sao servidas direto do disco em /media/<arquivo>
  // redirect:false para o GET /media (lista) nao virar redirect do serve-static
  app.useStaticAssets(app.get(MediaService).dir, { prefix: '/media', redirect: false });
  const port = Number(process.env.PORT ?? 3333);
  await app.listen(port);
  console.log(`Hermes2 API em http://localhost:${port}`);
}
bootstrap();
