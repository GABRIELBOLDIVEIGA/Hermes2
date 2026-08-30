import { Module } from '@nestjs/common';
import { WahaService } from './waha.service';

@Module({
  providers: [WahaService],
  exports: [WahaService],
})
export class WahaModule {}
