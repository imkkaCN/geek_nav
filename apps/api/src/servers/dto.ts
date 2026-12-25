import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';
import { Type } from 'class-transformer';

export class ReorderServersEntry { @IsInt() id: number; @IsInt() sort: number; }
export class ReorderServersDto {
  @IsArray() @ArrayMaxSize(500) @Type(() => ReorderServersEntry) entries: ReorderServersEntry[];
}

/** secret / dockerTls* 为只写字段：请求可带，响应永不回传（只回 hasSecret/hasDockerTls）。 */
export class CreateServerDto {
  @IsString() @MinLength(1) @MaxLength(128) name: string;
  /** agent 反连型可空（agent 主动连回，无需入站地址；填了仅作备注）；ssh/tcp 型必填（service 校验） */
  @IsOptional() @IsString() @MaxLength(255) host?: string;
  @IsOptional() @IsInt() @Min(0) @Max(65535) port?: number;
  // 新建默认 agent 反连（推荐）；ssh / docker_tcp_tls 为可选入口；本机 socket 已下线
  @IsOptional() @IsIn(['agent', 'ssh', 'docker_tcp_tls'], { message: '新建服务器只支持 Agent 反连、SSH 或 Docker TCP + TLS，不支持本机 Socket' })
  connType?: 'agent' | 'ssh' | 'docker_tcp_tls';
  @IsOptional() @IsString() @MaxLength(128) sshUser?: string;
  @IsOptional() @IsInt() @Min(1) @Max(65535) sshPort?: number;
  @IsOptional() @IsIn(['password', 'key', 'none']) authType?: 'password' | 'key' | 'none';
  @IsOptional() @IsString() @MaxLength(20000) secret?: string;
  @IsOptional() @IsString() @MaxLength(20000) dockerTlsCa?: string;
  @IsOptional() @IsString() @MaxLength(20000) dockerTlsCert?: string;
  @IsOptional() @IsString() @MaxLength(20000) dockerTlsKey?: string;
  /** Compose 扫描根目录，逗号/换行分隔绝对路径（服务端再校验格式，防 shell 注入字符） */
  @IsOptional() @IsString() @MaxLength(2048) composeDirs?: string;
  /** SSH 主机公钥 SHA256 指纹（非秘密），填了连接时校验 */
  @IsOptional() @IsString() @MaxLength(128) sshHostKey?: string;
  /** 混合连接：ssh 型同时填 dockerHost 时 Docker 走 TCP+TLS（监控/终端仍 SSH） */
  @IsOptional() @IsString() @MaxLength(255) dockerHost?: string;
  @IsOptional() @IsInt() @Min(0) @Max(65535) dockerPort?: number;
  @IsOptional() @IsBoolean() enableDocker?: boolean;
  @IsOptional() @IsBoolean() enableMonitor?: boolean;
  /** Agent 能力分级：只读/写/终端三个独立开关，默认关（默认只监控） */
  @IsOptional() @IsBoolean() agentDockerRead?: boolean;
  @IsOptional() @IsBoolean() agentDockerWrite?: boolean;
  @IsOptional() @IsBoolean() agentTerminal?: boolean;
  @IsOptional() @IsInt() sortOrder?: number;
  /** 逗号分隔标签 */
  @IsOptional() @IsString() @MaxLength(255) tags?: string;
}
/** 更新：connType 枚举保留 docker_socket 仅供存量本机记录原样保存；切入 socket 由 service 拒绝。 */
export class UpdateServerDto {
  @IsOptional() @IsString() @MaxLength(128) name?: string;
  @IsOptional() @IsString() @MaxLength(255) host?: string;
  @IsOptional() @IsInt() @Min(0) @Max(65535) port?: number;
  @IsOptional() @IsIn(['agent', 'ssh', 'docker_tcp_tls', 'docker_socket']) connType?: 'agent' | 'ssh' | 'docker_tcp_tls' | 'docker_socket';
  @IsOptional() @IsString() @MaxLength(128) sshUser?: string;
  @IsOptional() @IsInt() @Min(1) @Max(65535) sshPort?: number;
  @IsOptional() @IsIn(['password', 'key', 'none']) authType?: 'password' | 'key' | 'none';
  @IsOptional() @IsString() @MaxLength(20000) secret?: string;
  @IsOptional() @IsString() @MaxLength(20000) dockerTlsCa?: string;
  @IsOptional() @IsString() @MaxLength(20000) dockerTlsCert?: string;
  @IsOptional() @IsString() @MaxLength(20000) dockerTlsKey?: string;
  @IsOptional() @IsString() @MaxLength(2048) composeDirs?: string;
  @IsOptional() @IsString() @MaxLength(128) sshHostKey?: string;
  /** true 时清除已存凭据（secret 与 Docker TLS 三件套） */
  /** 混合连接：ssh 型同时填 dockerHost 时 Docker 走 TCP+TLS（监控/终端仍 SSH） */
  @IsOptional() @IsString() @MaxLength(255) dockerHost?: string;
  @IsOptional() @IsInt() @Min(0) @Max(65535) dockerPort?: number;
  @IsOptional() @IsBoolean() enableDocker?: boolean;
  @IsOptional() @IsBoolean() enableMonitor?: boolean;
  /** Agent 能力分级：只读/写/终端三个独立开关，默认关（默认只监控） */
  @IsOptional() @IsBoolean() agentDockerRead?: boolean;
  @IsOptional() @IsBoolean() agentDockerWrite?: boolean;
  @IsOptional() @IsBoolean() agentTerminal?: boolean;
  @IsOptional() @IsInt() sortOrder?: number;
  @IsOptional() @IsBoolean() clearSecret?: boolean;
  /** 逗号分隔标签，空字符串清除 */
  @IsOptional() @IsString() @MaxLength(255) tags?: string;
}

/** 保存前测试连接：字段同新建；带 id 时复用该服务器已存凭据（编辑态留空不改）。
 *  connType 允许 docker_socket 仅为编辑存量本机记录时原样测试，新建仍被 service 拒绝。 */
export class TestServerDto {
  @IsOptional() @IsInt() @Min(1) id?: number;
  @IsOptional() @IsString() @MaxLength(128) name?: string;
  @IsOptional() @IsString() @MaxLength(255) host?: string;
  @IsOptional() @IsInt() @Min(0) @Max(65535) port?: number;
  @IsOptional() @IsIn(['agent', 'ssh', 'docker_tcp_tls', 'docker_socket']) connType?: 'agent' | 'ssh' | 'docker_tcp_tls' | 'docker_socket';
  @IsOptional() @IsString() @MaxLength(128) sshUser?: string;
  @IsOptional() @IsInt() @Min(1) @Max(65535) sshPort?: number;
  @IsOptional() @IsIn(['password', 'key', 'none']) authType?: 'password' | 'key' | 'none';
  @IsOptional() @IsString() @MaxLength(20000) secret?: string;
  @IsOptional() @IsString() @MaxLength(20000) dockerTlsCa?: string;
  @IsOptional() @IsString() @MaxLength(20000) dockerTlsCert?: string;
  @IsOptional() @IsString() @MaxLength(20000) dockerTlsKey?: string;
  /** 与新建/更新一致：表单整包提交测试，扫描目录也要接受（service 再校验路径格式） */
  @IsOptional() @IsString() @MaxLength(2048) composeDirs?: string;
  @IsOptional() @IsString() @MaxLength(128) sshHostKey?: string;
  @IsOptional() @IsString() @MaxLength(255) dockerHost?: string;
  @IsOptional() @IsInt() @Min(0) @Max(65535) dockerPort?: number;
  @IsOptional() @IsBoolean() enableDocker?: boolean;
  @IsOptional() @IsBoolean() enableMonitor?: boolean;
  /** Agent 能力分级：只读/写/终端三个独立开关，默认关（默认只监控） */
  @IsOptional() @IsBoolean() agentDockerRead?: boolean;
  @IsOptional() @IsBoolean() agentDockerWrite?: boolean;
  @IsOptional() @IsBoolean() agentTerminal?: boolean;
  @IsOptional() @IsBoolean() clearSecret?: boolean;
  @IsOptional() @IsString() @MaxLength(255) tags?: string;
}
