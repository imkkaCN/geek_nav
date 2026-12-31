import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, OneToOne, PrimaryColumn, PrimaryGeneratedColumn, Unique, UpdateDateColumn } from 'typeorm';
import { User } from './user.entity';
import { NavItem } from './nav.entity';

/**
 * 第六阶段实体：承接现网 hn_user_prefs / hn_user_pins / hn_user_recent /
 * hn_user_clicks / hn_meta / hn_users.wallpaper_data（迁移 dry-run 的无目标表阻塞）。
 * MySQL 5.7 约束同 ops.entity：utf8mb4、枚举 VARCHAR、无 JSON/CHECK、索引列 ≤191。
 * pins/recent/clicks 只指向 items（现网 item_id 可指向文件夹行，迁移时孤儿计数跳过，
 * 见 scripts/migrate-hn-to-v2.mjs）；item 删除由外键 CASCADE 清理个人痕迹。
 */

export const WALLPAPERS = ['none', 'aurora', 'grid', 'sunset', 'ocean', 'custom',
  'rays', 'waves', 'peaks',
  // 复古像素颜色编码进壁纸值（retro-<color>），免加列即可跨设备同步
  'retro-mustard', 'retro-gray', 'retro-cream', 'retro-blue',
  'retro-red', 'retro-purple', 'retro-green', 'retro-orange'] as const;
export type WallpaperKind = (typeof WALLPAPERS)[number];
export const PREF_LAYOUTS = ['cozy', 'compact', 'list'] as const;
export type PrefLayout = (typeof PREF_LAYOUTS)[number];

/** 个人偏好：一人一行，无行 = 默认值（service 层补齐）。layout 存现网口径 cozy/compact/list。 */
@Entity({ name: 'user_prefs', comment: '用户个人偏好' })
export class UserPref {
  @PrimaryColumn({ name: 'user_id', type: 'int', comment: '用户ID' }) userId: number;
  @OneToOne(() => User, { onDelete: 'CASCADE' }) @JoinColumn({ name: 'user_id' }) user: User;
  @Column({ type: 'varchar', length: 20, default: 'aurora', comment: '壁纸类型(none/aurora/grid/sunset/ocean/custom/rays/waves/peaks/retro-<color>/solid-<rrggbb>)' }) wallpaper: string;
  /** 自定义壁纸外链或 /api/users/me/wallpaper?v=…；空 = 无 */
  @Column({ name: 'wallpaper_url', type: 'varchar', length: 2048, nullable: true, comment: '自定义壁纸链接' }) wallpaperUrl: string | null;
  @Column({ type: 'varchar', length: 20, default: 'cozy', comment: '布局(cozy/compact/list)' }) layout: PrefLayout;
  @Column({ name: 'docker_view', type: 'varchar', length: 10, default: 'card', comment: 'Docker视图(card/list)' }) dockerView: 'card' | 'list';
  @Column({ name: 'monitor_view', type: 'varchar', length: 10, default: 'card', comment: '监控视图(card/list)' }) monitorView: 'card' | 'list';
  @Column({ name: 'show_clock_weather', type: 'tinyint', width: 1, default: 1, comment: '是否显示时钟天气(1是/0否)' }) showClockWeather: boolean;
  @Column({ name: 'weather_city', type: 'varchar', length: 60, default: '', comment: '天气城市' }) weatherCity: string;
  @Column({ name: 'weather_mode', type: 'varchar', length: 10, default: 'city', comment: '天气定位方式(city/geo)' }) weatherMode: 'city' | 'geo';
  @Column({ name: 'weather_lat', type: 'double', nullable: true, comment: '天气纬度' }) weatherLat: number | null;
  @Column({ name: 'weather_lon', type: 'double', nullable: true, comment: '天气经度' }) weatherLon: number | null;
  @Column({ name: 'weather_place', type: 'varchar', length: 60, default: '', comment: '天气地点名' }) weatherPlace: string;
  // v2 前端设置一并入 prefs（现网无此三列，迁移时用默认值）：主题/链接模式/搜索引擎
  @Column({ type: 'varchar', length: 16, default: 'dark', comment: '主题(dark/light/system)' }) theme: 'dark' | 'light' | 'system';
  @Column({ name: 'link_mode', type: 'varchar', length: 8, default: 'lan', comment: '链接模式(lan内网优先/wan外网)' }) linkMode: 'lan' | 'wan';
  @Column({ name: 'search_engine', type: 'varchar', length: 32, default: 'google', comment: '搜索引擎' }) searchEngine: string;
  /** 折叠的导航分组 ID，逗号分隔（MySQL 5.7 不用 JSON 列）；空 = 全部展开 */
  @Column({ name: 'collapsed_group_ids', type: 'text', nullable: true, comment: '折叠的导航分组ID(逗号分隔)' }) collapsedGroupIds: string | null;
  @Column({ name: 'show_search', type: 'tinyint', width: 1, default: 1, comment: '是否显示首页搜索(1是/0否)' }) showSearch: boolean;
  @Column({ name: 'auto_hide_header', type: 'tinyint', width: 1, default: 0, comment: '菜单栏自动隐藏(1是/0否)' }) autoHideHeader: boolean;
  @Column({ name: 'show_ai_access', type: 'tinyint', width: 1, default: 1, comment: '是否显示AI接入入口(1是/0否)' }) showAiAccess: boolean;
  @Column({ name: 'liquid_glass', type: 'tinyint', width: 1, default: 1, comment: '液态玻璃效果(1开/0关)' }) liquidGlass: boolean;
  @Column({ name: 'tour_seen', type: 'tinyint', width: 1, default: 0, comment: '功能引导已看(1是/0否)' }) tourSeen: boolean;
  @CreateDateColumn({ name: 'created_at', comment: '创建时间' }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at', comment: '更新时间' }) updatedAt: Date;
}

abstract class UserItemTrace {
  @PrimaryGeneratedColumn({ comment: '主键' }) id: number;
  @Column({ name: 'user_id', type: 'int', comment: '用户ID' }) userId: number;
  @ManyToOne(() => User, { onDelete: 'CASCADE' }) @JoinColumn({ name: 'user_id' }) user: User;
  @Column({ name: 'item_id', type: 'int', comment: '导航链接ID' }) itemId: number;
  @ManyToOne(() => NavItem, { onDelete: 'CASCADE' }) @JoinColumn({ name: 'item_id' }) item: NavItem;
  @CreateDateColumn({ name: 'created_at', comment: '创建时间' }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at', comment: '更新时间' }) updatedAt: Date;
}

/** 置顶：一人一组有序 item（sort 升序展示）。 */
@Entity({ name: 'user_pins', comment: '用户置顶链接' })
@Unique(['userId', 'itemId'])
@Index(['userId', 'sort'])
export class UserPin extends UserItemTrace {
  @Column({ type: 'int', default: 0, comment: '排序值(升序)' }) sort: number;
}

/** 最近使用：at_ms 保留现网毫秒口径（迁移原样搬运），sort 为现网顺序兜底。 */
@Entity({ name: 'user_recent', comment: '用户最近使用链接' })
@Index('idx_recent_user_at_updated', ['userId', 'atMs', 'updatedAt'])
@Unique(['userId', 'itemId'])
@Index(['userId', 'atMs'])
export class UserRecent extends UserItemTrace {
  @Column({ name: 'at_ms', type: 'bigint', default: 0, comment: '最近使用时间(毫秒时间戳)' }) atMs: string;
  @Column({ type: 'int', default: 0, comment: '排序值(升序)' }) sort: number;
}

/** 点击计数：最常使用按 clicks 降序。 */
@Entity({ name: 'user_clicks', comment: '用户链接点击计数' })
@Unique(['userId', 'itemId'])
@Index(['userId', 'clicks'])
export class UserClick extends UserItemTrace {
  @Column({ type: 'int', default: 0, comment: '点击次数' }) clicks: number;
}

/** 站点级键值（现网 hn_meta：title/schemaVersion/seeded* 等）。读公开、写仅管理员。 */
@Entity({ name: 'site_meta', comment: '站点级键值配置' })
export class SiteMeta {
  @PrimaryColumn({ name: 'k', type: 'varchar', length: 64, comment: '配置键' }) key: string;
  @Column({ name: 'v', type: 'varchar', length: 500, default: '', comment: '配置值' }) value: string;
  @UpdateDateColumn({ name: 'updated_at', comment: '更新时间' }) updatedAt: Date;
}

/** 自定义壁纸文件元数据（同头像：图片落文件存储，DB 只存 file_path，≤5MB 校验）。 */
@Entity({ name: 'user_wallpapers', comment: '用户自定义壁纸文件元数据' })
export class UserWallpaper {
  @PrimaryColumn({ name: 'user_id', type: 'int', comment: '用户ID' }) userId: number;
  @OneToOne(() => User, { onDelete: 'CASCADE' }) @JoinColumn({ name: 'user_id' }) user: User;
  @Column({ type: 'varchar', length: 32, comment: '文件MIME类型' }) mime: string;
  @Column({ type: 'int', comment: '文件大小(字节)' }) size: number;
  @Column({ type: 'int', nullable: true, comment: '图片宽度(像素)' }) width: number | null;
  @Column({ type: 'int', nullable: true, comment: '图片高度(像素)' }) height: number | null;
  @Column({ name: 'file_path', type: 'varchar', length: 512, comment: '壁纸文件存储相对路径' }) filePath: string;
  @UpdateDateColumn({ name: 'updated_at', comment: '更新时间' }) updatedAt: Date;
}
