import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/** Passkey（WebAuthn）凭据：一个用户可绑多个设备，credential_id 全局唯一。 */
@Entity({ name: 'passkey_credentials', comment: 'Passkey凭据' })
export class PasskeyCredential {
  @PrimaryGeneratedColumn({ comment: '主键' }) id: number;
  @Index() @Column({ name: 'user_id', type: 'int', comment: '所属用户ID' }) userId: number;
  @Index({ unique: true }) @Column({ name: 'credential_id', type: 'varchar', length: 191, comment: 'WebAuthn凭据ID(base64url)' }) credentialId: string;
  @Column({ name: 'public_key', type: 'text', comment: '凭据公钥(base64url)' }) publicKey: string;
  @Column({ type: 'bigint', default: 0, comment: '签名计数器' }) counter: number;
  @Column({ type: 'varchar', length: 255, nullable: true, comment: '传输方式(逗号分隔)' }) transports: string | null;
  @Column({ name: 'device_type', type: 'varchar', length: 32, nullable: true, comment: '设备类型(singleDevice/multiDevice)' }) deviceType: string | null;
  @Column({ name: 'backed_up', type: 'tinyint', default: 0, comment: '是否已备份同步' }) backedUp: number;
  @Column({ type: 'varchar', length: 64, default: '', comment: '凭据名称' }) name: string;
  @Column({ name: 'last_used_at', type: 'datetime', precision: 6, nullable: true, comment: '最近使用时间' }) lastUsedAt: Date | null;
  @CreateDateColumn({ name: 'created_at', comment: '创建时间' }) createdAt: Date;
}
