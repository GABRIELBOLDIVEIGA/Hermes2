import { Body, Controller, Delete, Get, Param, Patch, Post, Put } from '@nestjs/common';
import { CreateSessionDto, UpdateSessionDto } from './session.dto';
import { SessionsService } from './sessions.service';

@Controller('sessions')
export class SessionsController {
  constructor(private readonly sessions: SessionsService) {}

  @Get()
  list() {
    return this.sessions.list();
  }

  @Post()
  create(@Body() dto: CreateSessionDto) {
    return this.sessions.create(dto);
  }

  @Post('sync')
  sync() {
    return this.sessions.syncFromWaha();
  }

  // antes de ':id', senao "defaults" seria lido como id de sessao
  @Get('defaults')
  defaults() {
    return this.sessions.getDefaults();
  }

  @Put('defaults')
  updateDefaults(@Body() dto: UpdateSessionDto) {
    return this.sessions.updateDefaults(dto);
  }

  @Get(':id')
  get(@Param('id') id: string) {
    return this.sessions.get(id);
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body() dto: UpdateSessionDto) {
    return this.sessions.update(id, dto);
  }

  @Get(':id/qr')
  qr(@Param('id') id: string) {
    return this.sessions.qr(id);
  }

  @Post(':id/start')
  start(@Param('id') id: string) {
    return this.sessions.start(id);
  }

  @Post(':id/stop')
  stop(@Param('id') id: string) {
    return this.sessions.stop(id);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.sessions.remove(id);
  }
}
