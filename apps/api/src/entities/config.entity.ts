import { Column, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

/**
 * 登录/发信配置（2026-12-30 搬后台）：管理员在站点设置里配 OIDC/Google/
 * GitHub/SMTP/Resend/开放注册，不再要求部署者改环境变量。
 * 非 secret 存 auth_config（k/v，v ≤1000）；secret 单独存 site_secrets，
 * 只存 MASTER_KEY 的 AES-256-GCM 密文（common/crypto），接口只回掩码。
 * 环境变量配了的项优先且后台只读锁定（兼容老部署）。
 * 两表都不经公开接口下发；公开注入只含布尔开关与显示名称。
 */
@Entity({ name: 'auth_config', comment: '登录/发信非密配置(键值)' })
export class AuthConfig {
  @PrimaryColumn({ name: 'k', type: 'varchar', length: 64, comment: '配置键' }) key: string;
  @Column({ name: 'v', type: 'varchar', length: 1000, default: '', comment: '配置值' }) value: string;
  @UpdateDateColumn({ name: 'updated_at', comment: '更新时间' }) updatedAt: Date;
}

@Entity({ name: 'site_secrets', comment: '站点密钥(MASTER_KEY加密密文)' })
export class SiteSecret {
  @PrimaryColumn({ name: 'k', type: 'varchar', length: 64, comment: '密钥键' }) key: string;
  /** AES-256-GCM 密文（v1:iv:tag:ct），永不经接口回传 */
  @Column({ name: 'v_enc', type: 'text', comment: '密文(v1:iv:tag:ct)' }) valueEnc: string;
  @UpdateDateColumn({ name: 'updated_at', comment: '更新时间' }) updatedAt: Date;
}
