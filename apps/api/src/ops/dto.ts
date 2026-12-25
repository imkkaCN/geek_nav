import { IsBoolean, IsInt, IsNumber, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

/** agent 上报指标：全部可选但给了就必须在合理范围（防脏数据污染历史/摘要）。 */
export class AgentReportDto {
  @IsOptional() @IsString() @MaxLength(40) ts?: string;
  @IsOptional() @IsNumber() @Min(0) @Max(100) cpuPct?: number;
  @IsOptional() @IsInt() @Min(0) @Max(10485760) memUsedMb?: number;
  @IsOptional() @IsInt() @Min(0) @Max(10485760) memTotalMb?: number;
  @IsOptional() @IsInt() @Min(0) @Max(1073741824) diskUsedMb?: number;
  @IsOptional() @IsInt() @Min(0) @Max(1073741824) diskTotalMb?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(10000) load1?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(10000) load5?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(10000) load15?: number;
  @IsOptional() @IsNumber() @Min(0) netRxBytes?: number;
  @IsOptional() @IsNumber() @Min(0) netTxBytes?: number;
  @IsOptional() @IsInt() @Min(0) uptimeSec?: number;
  @IsOptional() @IsString() @MaxLength(128) hostname?: string;
  @IsOptional() @IsInt() @Min(1) @Max(1024) cpuCores?: number;
  @IsOptional() @IsInt() @Min(0) @Max(100000) containerRunning?: number;
  @IsOptional() @IsInt() @Min(0) @Max(100000) containerTotal?: number;
  @IsOptional() @IsInt() @Min(0) @Max(10485760) swapUsedMb?: number;
  @IsOptional() @IsInt() @Min(0) @Max(10485760) swapTotalMb?: number;
  @IsOptional() @IsInt() @Min(0) @Max(10000000) tcpConnCount?: number;
  @IsOptional() @IsInt() @Min(0) @Max(10000000) udpConnCount?: number;
  @IsOptional() @IsInt() @Min(0) @Max(10000000) processCount?: number;
  @IsOptional() @IsString() @MaxLength(64) platform?: string;
  @IsOptional() @IsString() @MaxLength(64) arch?: string;
  @IsOptional() @IsString() @MaxLength(128) cpuModel?: string;
}

/** 容器写操作：confirm 必须显式 true（service 再校验并审计）。 */
export class ContainerActionDto {
  @IsOptional() @IsInt() @Min(1) serverId?: number;
  @IsOptional() @IsBoolean() confirm?: boolean;
  @IsOptional() @IsInt() @Min(0) @Max(60) timeoutSec?: number;
}

export class ComposeDeployDto {
  @IsOptional() @IsInt() @Min(1) serverId?: number;
  @IsOptional() @IsBoolean() confirm?: boolean;
  @IsOptional() @IsBoolean() pull?: boolean;
}

/** Compose 校验（不落盘）：基础校验 + SSH 临时目录 docker compose config。 */
export class ComposeValidateDto {
  @IsOptional() @IsInt() @Min(1) serverId?: number;
  @IsString() @MaxLength(262144) composeContent: string;
  @IsOptional() @IsString() @MaxLength(262144) envContent?: string;
}

/** Compose 保存：只写栈 workingDir 内 compose/.env，保存前备份，写开关+confirm+审计。 */
export class ComposeSaveDto {
  @IsOptional() @IsInt() @Min(1) serverId?: number;
  @IsOptional() @IsBoolean() confirm?: boolean;
  @IsString() @MaxLength(262144) composeContent: string;
  /** 不传 = 不改 .env；传空字符串 = 清空/新建空 .env */
  @IsOptional() @IsString() @MaxLength(262144) envContent?: string;
  @IsOptional() @IsBoolean() deploy?: boolean;
  @IsOptional() @IsBoolean() pull?: boolean;
}

/** 新建栈：父目录+栈名（目录不存在或为空才建），SSH 必需，写开关+confirm+审计。 */
export class ComposeCreateDto {
  @IsOptional() @IsInt() @Min(1) serverId?: number;
  @IsOptional() @IsBoolean() confirm?: boolean;
  @IsString() @MaxLength(512) parentDir: string;
  @IsString() @MaxLength(64) name: string;
  @IsOptional() @IsString() @MaxLength(16) template?: string;
  @IsOptional() @IsString() @MaxLength(262144) composeContent?: string;
  @IsOptional() @IsString() @MaxLength(262144) envContent?: string;
  @IsOptional() @IsBoolean() deploy?: boolean;
}

/** 监控保留期（天，部分更新）：范围与 retention.service 的 RETENTION_LIMITS 一致，service 再校验一遍。 */
export class UpdateRetentionDto {
  @IsOptional() @IsInt() @Min(1) @Max(90) rawDays?: number;
  @IsOptional() @IsInt() @Min(7) @Max(365) m5Days?: number;
  @IsOptional() @IsInt() @Min(30) @Max(1825) h1Days?: number;
}
