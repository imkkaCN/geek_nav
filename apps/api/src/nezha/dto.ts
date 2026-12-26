import { IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';

/** 服务监控：http target 为 URL，tcp/ping/ssl 为主机（可带端口，port 列优先）。 */
export class CreateServiceDto {
  @IsString() @MinLength(1) @MaxLength(128) name: string;
  @IsIn(['http', 'tcp', 'ping', 'ssl']) type: 'http' | 'tcp' | 'ping' | 'ssl';
  @IsString() @MinLength(1) @MaxLength(1024) target: string;
  @IsOptional() @IsInt() @Min(1) @Max(65535) port?: number | null;
  @IsOptional() @IsInt() @Min(10) @Max(86400) intervalSec?: number;
  @IsOptional() @IsBoolean() enabled?: boolean;
  @IsOptional() @IsBoolean() isPublic?: boolean;
  @IsOptional() @IsString() @MaxLength(64) groupName?: string | null;
  @IsOptional() @IsInt() @Min(0) @Max(9999) sortOrder?: number;
  @IsOptional() @IsString() @MaxLength(1024) iconUrl?: string | null;
}
export class UpdateServiceDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(128) name?: string;
  @IsOptional() @IsIn(['http', 'tcp', 'ping', 'ssl']) type?: 'http' | 'tcp' | 'ping' | 'ssl';
  @IsOptional() @IsString() @MinLength(1) @MaxLength(1024) target?: string;
  /** null 清除端口（回落 target 内嵌端口 / 类型默认值） */
  @IsOptional() @IsInt() @Min(1) @Max(65535) port?: number | null;
  @IsOptional() @IsInt() @Min(10) @Max(86400) intervalSec?: number;
  @IsOptional() @IsBoolean() enabled?: boolean;
  @IsOptional() @IsBoolean() isPublic?: boolean;
  @IsOptional() @IsString() @MaxLength(64) groupName?: string | null;
  @IsOptional() @IsInt() @Min(0) @Max(9999) sortOrder?: number;
  @IsOptional() @IsString() @MaxLength(1024) iconUrl?: string | null;
}

/**
 * 通知渠道：secret 只写（webhook Bearer / telegram bot token），响应只回 hasSecret。
 * scope 决定接收哪类告警：server=服务器告警，service=服务告警，both=都收（默认）。
 */
export class CreateChannelDto {
  @IsString() @MinLength(1) @MaxLength(128) name: string;
  @IsIn(['webhook', 'bark', 'telegram', 'email']) type: 'webhook' | 'bark' | 'telegram' | 'email';
  /** webhook/bark 为 http(s) URL（bark 为基址）；telegram 为 chat_id；email 为收件邮箱 */
  @IsString() @MinLength(1) @MaxLength(4096) url: string;
  @IsOptional() @IsString() @MaxLength(4096) secret?: string | null;
  @IsOptional() @IsBoolean() enabled?: boolean;
  @IsOptional() @IsIn(['server', 'service', 'both']) scope?: 'server' | 'service' | 'both';
}
export class UpdateChannelDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(128) name?: string;
  @IsOptional() @IsIn(['webhook', 'bark', 'telegram', 'email']) type?: 'webhook' | 'bark' | 'telegram' | 'email';
  @IsOptional() @IsString() @MinLength(1) @MaxLength(4096) url?: string;
  /** 缺省不改；空字符串/null 清除；非空重新加密存储 */
  @IsOptional() @IsString() @MaxLength(4096) secret?: string | null;
  @IsOptional() @IsBoolean() enabled?: boolean;
  @IsOptional() @IsIn(['server', 'service', 'both']) scope?: 'server' | 'service' | 'both';
}

/**
 * 告警配置 PUT：字段可部分给，缺省保留当前值
 * （无行用默认 90/90/90/离线开/服务 down 开/SSL 提前 7 天，sslExpiryDays 0=关）。
 */
export class UpdateAlertConfigDto {
  @IsOptional() @IsInt() @Min(1) @Max(100) cpuThreshold?: number;
  @IsOptional() @IsInt() @Min(1) @Max(100) memThreshold?: number;
  @IsOptional() @IsInt() @Min(1) @Max(100) diskThreshold?: number;
  @IsOptional() @IsBoolean() offlineAlert?: boolean;
  @IsOptional() @IsBoolean() serviceDownAlert?: boolean;
  @IsOptional() @IsInt() @Min(0) @Max(365) sslExpiryDays?: number;
  @IsOptional() @IsBoolean() serverGlobalEnabled?: boolean;
  @IsOptional() @IsBoolean() serviceGlobalEnabled?: boolean;
}

/**
 * 单项告警绑定 PUT（按 targetType+targetKey upsert）：
 * channelIds 必须是本人渠道；规则字段缺省/null = 回落全局 alert_configs
 * （docker 两开关缺省按开）。enabled=false = 停用绑定、回落全局 scope 触发。
 */
export class UpsertBindingDto {
  @IsIn(['server', 'service', 'docker']) targetType: 'server' | 'service' | 'docker';
  /** server/service 为 id 字符串；docker 为「服务器ID:容器名」 */
  @IsString() @MinLength(1) @MaxLength(191) targetKey: string;
  @IsOptional() @IsString() @MaxLength(255) targetName?: string | null;
  @IsArray() @IsInt({ each: true }) @Min(1, { each: true }) channelIds: number[];
  @IsOptional() @IsBoolean() enabled?: boolean;
  @IsOptional() @IsInt() @Min(1) @Max(100) cpuThreshold?: number | null;
  @IsOptional() @IsInt() @Min(1) @Max(100) memThreshold?: number | null;
  @IsOptional() @IsInt() @Min(1) @Max(100) diskThreshold?: number | null;
  @IsOptional() @IsBoolean() offlineAlert?: boolean | null;
  @IsOptional() @IsBoolean() serviceDownAlert?: boolean | null;
  @IsOptional() @IsInt() @Min(0) @Max(365) sslExpiryDays?: number | null;
  @IsOptional() @IsBoolean() containerStoppedAlert?: boolean | null;
  @IsOptional() @IsBoolean() containerUnhealthyAlert?: boolean | null;
}
