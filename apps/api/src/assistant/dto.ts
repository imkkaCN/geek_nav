import { ArrayMaxSize, IsArray, IsIn, IsOptional, IsString, MaxLength, MinLength, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';

export const AI_PROVIDERS = ['doubao', 'deepseek', 'siliconflow', 'gemini', 'openrouter', 'custom'] as const;

export class SaveAiConfigDto {
  @IsIn(AI_PROVIDERS) provider: string;
  @IsString() @MinLength(1) @MaxLength(512) baseUrl: string;
  @IsString() @MinLength(1) @MaxLength(255) model: string;
  /** 已保存过时可不传（沿用旧 Key）；首次保存必填（service 校验） */
  @IsOptional() @IsString() @MaxLength(1024) apiKey?: string;
}

/** 测试连接：传了字段就测这份（未保存的表单值），没传用已保存配置 */
export class TestAiConfigDto {
  @IsOptional() @IsIn(AI_PROVIDERS) provider?: string;
  @IsOptional() @IsString() @MaxLength(512) baseUrl?: string;
  @IsOptional() @IsString() @MaxLength(255) model?: string;
  @IsOptional() @IsString() @MaxLength(1024) apiKey?: string;
}

export class ChatMessageDto {
  @IsIn(['user', 'assistant']) role: 'user' | 'assistant';
  @IsString() @MinLength(1) @MaxLength(20000) content: string;
}

export class AiChatDto {
  @IsArray() @ArrayMaxSize(40) @ValidateNested({ each: true }) @Type(() => ChatMessageDto)
  messages: ChatMessageDto[];
}
