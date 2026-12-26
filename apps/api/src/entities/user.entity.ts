import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
export type UserRole = 'admin' | 'user';
/**
 * 密码算法：bcrypt 为现行（bcryptjs cost 12；选它而非 argon2 是为免原生编译，
 * 强度足够，见 README-staging 技术选型）；scrypt 为现网旧哈希
 * （password_hash 打包 `scrypt$<saltHex>$<hashHex>`，64 字节派生），
 * 登录校验通过后自动 rehash 升级 bcrypt（见 auth/password.ts）。
 * username 唯一可空：现网无邮箱用户靠用户名+密码登录；email 可空（多 NULL 不冲突）。
 */
export type PasswordAlgo = 'bcrypt' | 'scrypt';
@Entity({ name: 'users', comment: '用户账号' })
export class User {
  @PrimaryGeneratedColumn({ comment: '主键' }) id: number;
  @Index({ unique: true }) @Column({ type: 'varchar', length: 64, nullable: true, comment: '用户名(唯一,可空)' }) username: string | null;
  @Index({ unique: true }) @Column({ type: 'varchar', length: 191, nullable: true, comment: '邮箱(唯一,可空)' }) email: string | null;
  @Column({ name: 'password_hash', type: 'varchar', length: 255, nullable: true, comment: '密码哈希' }) passwordHash: string | null;
  @Column({ name: 'password_algo', type: 'varchar', length: 16, default: 'bcrypt', comment: '密码算法(bcrypt/scrypt)' }) passwordAlgo: PasswordAlgo;
  @Column({ type: 'varchar', length: 64, default: '', comment: '昵称' }) nickname: string;
  /** 个人公开状态页 slug（/status/<slug>，唯一；空=首次访问监控时按用户名生成） */
  @Index({ unique: true }) @Column({ name: 'status_slug', type: 'varchar', length: 64, nullable: true, comment: '个人状态页slug(唯一,可空)' }) statusSlug: string | null;
  @Column({ name: 'avatar_url', type: 'varchar', length: 512, nullable: true, comment: '头像链接' }) avatarUrl: string | null;
  @Column({ type: 'varchar', length: 255, nullable: true, comment: '个人简介' }) bio: string | null;
  @Column({ type: 'varchar', length: 16, default: 'user', comment: '角色(admin管理员/user普通用户)' }) role: UserRole;
  // 128*4=512 字节 < 767，utf8mb4 唯一索引在 MySQL 5.7 安全
  @Index({ unique: true }) @Column({ name: 'google_sub', type: 'varchar', length: 128, nullable: true, comment: 'Google账号唯一标识' }) googleSub: string | null;
  @Index({ unique: true }) @Column({ name: 'github_id', type: 'varchar', length: 64, nullable: true, comment: 'GitHub账号唯一标识' }) githubId: string | null;
  /** 现网 hn_users.last_login_at / sort_order 承接列 */
  @Column({ name: 'last_login_at', type: 'datetime', precision: 6, nullable: true, comment: '最近登录时间' }) lastLoginAt: Date | null;
  @Column({ name: 'sort_order', type: 'int', default: 0, comment: '排序值(升序)' }) sortOrder: number;
  @CreateDateColumn({ name: 'created_at', comment: '创建时间' }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at', comment: '更新时间' }) updatedAt: Date;
}
