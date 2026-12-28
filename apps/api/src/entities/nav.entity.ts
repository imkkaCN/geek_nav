import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, Unique, UpdateDateColumn } from 'typeorm';
import { User } from './user.entity';
export type Visibility = 'public' | 'private';

@Entity({ name: 'groups', comment: '导航分组' })
@Index(['visibility', 'sort'])
@Index(['ownerId', 'sort'])
export class NavGroup {
  @PrimaryGeneratedColumn({ comment: '主键' }) id: number;
  @Column({ type: 'varchar', length: 128, comment: '分组名称' }) name: string;
  @Column({ type: 'varchar', length: 512, nullable: true, comment: '分组图标' }) icon: string | null;
  @Column({ type: 'varchar', length: 16, default: 'private', comment: '可见性(public公共/private私有)' }) visibility: Visibility;
  @Column({ name: 'owner_id', type: 'int', nullable: true, comment: '所有者用户ID(公共内容为空)' }) ownerId: number | null;
  @ManyToOne(() => User, { onDelete: 'CASCADE', nullable: true }) @JoinColumn({ name: 'owner_id' }) owner: User | null;
  @Column({ type: 'int', default: 0, comment: '排序值(升序)' }) sort: number;
  @CreateDateColumn({ name: 'created_at', comment: '创建时间' }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at', comment: '更新时间' }) updatedAt: Date;
}

@Entity({ name: 'items', comment: '导航链接' })
@Index(['groupId', 'sort'])
@Index(['ownerId'])
@Index(['visibility'])
export class NavItem {
  @PrimaryGeneratedColumn({ comment: '主键' }) id: number;
  @Column({ name: 'group_id', type: 'int', comment: '所属分组ID' }) groupId: number;
  @ManyToOne(() => NavGroup, { onDelete: 'CASCADE' }) @JoinColumn({ name: 'group_id' }) group: NavGroup;
  @Column({ type: 'varchar', length: 255, comment: '链接标题' }) title: string;
  @Column({ type: 'varchar', length: 2048, comment: '链接地址' }) url: string;
  /** 内网地址（可选）：链接模式=内网优先时卡片跳这里，状态点也探测它 */
  @Column({ name: 'lan_url', type: 'varchar', length: 2048, nullable: true, comment: '内网链接地址' }) lanUrl: string | null;
  @Column({ type: 'varchar', length: 512, nullable: true, comment: '链接描述' }) description: string | null;
  @Column({ name: 'icon_url', type: 'varchar', length: 2000, nullable: true, comment: '图标链接' }) iconUrl: string | null; // 现网 icon 上限 2000，放宽避免迁移丢图标
  @Column({ type: 'varchar', length: 16, default: 'private', comment: '可见性(public公共/private私有)' }) visibility: Visibility;
  @Column({ name: 'owner_id', type: 'int', nullable: true, comment: '所有者用户ID(公共内容为空)' }) ownerId: number | null;
  @ManyToOne(() => User, { onDelete: 'CASCADE', nullable: true }) @JoinColumn({ name: 'owner_id' }) owner: User | null;
  @Column({ type: 'int', default: 0, comment: '排序值(升序)' }) sort: number;
  @CreateDateColumn({ name: 'created_at', comment: '创建时间' }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at', comment: '更新时间' }) updatedAt: Date;
}

@Entity({ name: 'folders', comment: '导航文件夹' })
@Index(['groupId', 'sort'])
@Index(['parentId', 'sort'])
@Index(['ownerId'])
export class Folder {
  @PrimaryGeneratedColumn({ comment: '主键' }) id: number;
  @Column({ name: 'group_id', type: 'int', comment: '所属分组ID' }) groupId: number;
  @ManyToOne(() => NavGroup, { onDelete: 'CASCADE' }) @JoinColumn({ name: 'group_id' }) group: NavGroup;
  /** 父文件夹ID：空=分组根层；多层嵌套靠自引用，空文件夹也是合法节点 */
  @Column({ name: 'parent_id', type: 'int', nullable: true, comment: '父文件夹ID(空为分组根层)' }) parentId: number | null;
  @ManyToOne(() => Folder, { onDelete: 'SET NULL', nullable: true }) @JoinColumn({ name: 'parent_id' }) parent: Folder | null;
  @Column({ type: 'varchar', length: 128, comment: '文件夹名称' }) name: string;
  @Column({ type: 'varchar', length: 512, nullable: true, comment: '文件夹描述' }) description: string | null;
  @Column({ type: 'varchar', length: 512, nullable: true, comment: '文件夹图标' }) icon: string | null;
  @Column({ type: 'varchar', length: 16, default: 'private', comment: '可见性(public公共/private私有)' }) visibility: Visibility;
  @Column({ name: 'owner_id', type: 'int', nullable: true, comment: '所有者用户ID(公共内容为空)' }) ownerId: number | null;
  @ManyToOne(() => User, { onDelete: 'CASCADE', nullable: true }) @JoinColumn({ name: 'owner_id' }) owner: User | null;
  @Column({ type: 'int', default: 0, comment: '排序值(升序)' }) sort: number;
  @CreateDateColumn({ name: 'created_at', comment: '创建时间' }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at', comment: '更新时间' }) updatedAt: Date;
}

@Entity({ name: 'folder_items', comment: '文件夹内链接关系' })
@Index('idx_fi_item_folder', ['itemId', 'folderId'])
@Unique(['folderId', 'itemId'])
@Index(['folderId', 'sort'])
export class FolderItem {
  @PrimaryGeneratedColumn({ comment: '主键' }) id: number;
  @Column({ name: 'folder_id', type: 'int', comment: '文件夹ID' }) folderId: number;
  @ManyToOne(() => Folder, { onDelete: 'CASCADE' }) @JoinColumn({ name: 'folder_id' }) folder: Folder;
  @Column({ name: 'item_id', type: 'int', comment: '导航链接ID' }) itemId: number;
  @ManyToOne(() => NavItem, { onDelete: 'CASCADE' }) @JoinColumn({ name: 'item_id' }) item: NavItem;
  @Column({ type: 'int', default: 0, comment: '排序值(升序)' }) sort: number;
}

export type HiddenTarget = 'group' | 'item' | 'folder' | 'prompt' | 'skill' | 'note' | 'todo';
@Entity({ name: 'user_hidden_public', comment: '用户隐藏的公共内容' })
@Unique(['userId', 'targetType', 'targetId'])
@Index(['userId'])
export class UserHiddenPublic {
  @PrimaryGeneratedColumn({ comment: '主键' }) id: number;
  @Column({ name: 'user_id', type: 'int', comment: '用户ID' }) userId: number;
  @ManyToOne(() => User, { onDelete: 'CASCADE' }) @JoinColumn({ name: 'user_id' }) user: User;
  @Column({ name: 'target_type', type: 'varchar', length: 16, comment: '目标类型(group/item/folder/prompt/skill/note/todo)' }) targetType: HiddenTarget;
  @Column({ name: 'target_id', type: 'int', comment: '目标ID' }) targetId: number;
  @CreateDateColumn({ name: 'created_at', comment: '创建时间' }) createdAt: Date;
}
