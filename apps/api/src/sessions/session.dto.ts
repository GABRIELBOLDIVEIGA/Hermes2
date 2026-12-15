import { Type } from 'class-transformer';
import { IsBoolean, IsInt, IsOptional, IsString, Matches, Max, Min } from 'class-validator';

export class CreateSessionDto {
  @IsString()
  @Matches(/^[a-zA-Z0-9._-]{3,40}$/, { message: 'nome deve ter 3-40 chars: letras, numeros, . _ -' })
  name: string;

  @IsOptional() @IsString() label?: string;
}

export class UpdateSessionDto {
  @IsOptional() @IsString() label?: string;
  @IsOptional() @IsBoolean() enabled?: boolean;

  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(23) windowStart?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(24) windowEnd?: number;
  @IsOptional() @IsString() timezone?: string;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(1440) replyMinMinutes?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(1440) replyMaxMinutes?: number;

  // qualquer duracao em minutos; o teto e so o do INTEGER do banco
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(2_147_483_647) warmupMinMinutes?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(2_147_483_647) warmupMaxMinutes?: number;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(1000) maxMessagesPerDay?: number;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(20) maxConcurrentConversations?: number;

  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(100) mediaChancePercent?: number;

  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(90) rampDays?: number;

  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(90) mediaMinAgeDays?: number;
}
