import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User, UserAvatar } from '../entities';
import { readUpload, removeUpload, saveUpload } from '../common/uploads';

/**
 * 头像上传：格式以文件魔数嗅探为准（不信任扩展名/Content-Type），
 * 大小 ≤2MB，边长 16~4096。裁剪由前端做，后端只校验+落文件存储（UPLOAD_DIR/avatars），
 * DB 只存 file_path 与 users.avatar_url=/uploads/avatars/<file> 链接（不存图片二进制）。
 * 旧接口 GET /api/users/:id/avatar 保留兼容（读文件返回）。
 */
export const AVATAR_MAX_BYTES = 2 * 1024 * 1024;
export const AVATAR_MIMES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] as const;

export interface AvatarInfo { mime: string; width: number | null; height: number | null }

export function sniffAvatar(buf: Buffer): AvatarInfo | null {
  if (buf.length < 16) return null;
  // PNG: 89 50 4E 47 + IHDR 宽高在 16/20
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47)
    return { mime: 'image/png', width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  // JPEG: FF D8 FF，扫 SOF0/SOF2 拿宽高
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    let off = 2;
    while (off + 9 < buf.length) {
      if (buf[off] !== 0xff) break;
      const marker = buf[off + 1];
      const len = buf.readUInt16BE(off + 2);
      if (marker === 0xc0 || marker === 0xc2)
        return { mime: 'image/jpeg', height: buf.readUInt16BE(off + 5), width: buf.readUInt16BE(off + 7) };
      if (len < 2) break;
      off += 2 + len;
    }
    return { mime: 'image/jpeg', width: null, height: null };
  }
  // WebP: RIFF....WEBP（VP8X 宽高在 24/27，存的是 -1 值）
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    if (buf.toString('ascii', 12, 16) === 'VP8X' && buf.length >= 30)
      return { mime: 'image/webp', width: buf.readUIntLE(24, 3) + 1, height: buf.readUIntLE(27, 3) + 1 };
    return { mime: 'image/webp', width: null, height: null };
  }
  // GIF: GIF87a/GIF89a，宽高小端 6/8
  if (buf.toString('ascii', 0, 4) === 'GIF8')
    return { mime: 'image/gif', width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) };
  return null;
}

/** 校验上传文件，返回嗅探信息；不合格抛 400 带稳定 code。 */
export function validateAvatar(file: { buffer: Buffer; mimetype?: string; size?: number } | undefined): AvatarInfo {
  if (!file || !file.buffer?.length)
    throw new BadRequestException({ code: 'AVATAR_EMPTY', message: '未收到头像文件（字段名 file）' });
  if (file.buffer.length > AVATAR_MAX_BYTES)
    throw new BadRequestException({ code: 'AVATAR_TOO_LARGE', message: `头像不能超过 ${AVATAR_MAX_BYTES / 1024 / 1024}MB` });
  const info = sniffAvatar(file.buffer);
  if (!info)
    throw new BadRequestException({ code: 'AVATAR_BAD_FORMAT', message: '只支持 PNG/JPEG/WebP/GIF 图片' });
  if (file.mimetype && (AVATAR_MIMES as readonly string[]).includes(file.mimetype) && file.mimetype !== info.mime)
    throw new BadRequestException({ code: 'AVATAR_BAD_FORMAT', message: '文件内容与声明格式不一致' });
  if (info.width != null && info.height != null) {
    if (info.width < 16 || info.height < 16)
      throw new BadRequestException({ code: 'AVATAR_TOO_SMALL', message: '头像边长至少 16px' });
    if (info.width > 4096 || info.height > 4096)
      throw new BadRequestException({ code: 'AVATAR_TOO_LARGE', message: '头像边长不能超过 4096px，请先裁剪压缩' });
  }
  return info;
}

@Injectable()
export class AvatarService {
  constructor(
    @InjectRepository(UserAvatar) private avatars: Repository<UserAvatar>,
    @InjectRepository(User) private users: Repository<User>,
  ) {}

  async upload(me: User, file: { buffer: Buffer; mimetype?: string; size?: number } | undefined) {
    const info = validateAvatar(file);
    const saved = await saveUpload('avatars', me.id, file!.buffer, info.mime);
    const row = {
      userId: me.id, mime: info.mime, size: file!.buffer.length,
      width: info.width, height: info.height, filePath: saved.filePath,
    };
    const existing = await this.avatars.findOne({ where: { userId: me.id } });
    const oldPath = existing?.filePath;
    try {
      if (existing) await this.avatars.save(Object.assign(existing, row));
      else await this.avatars.save(this.avatars.create(row));
    } catch (e) { await removeUpload(saved.filePath); throw e; }
    if (oldPath && oldPath !== saved.filePath) await removeUpload(oldPath); // 覆盖上传删旧文件
    me.avatarUrl = saved.url;
    await this.users.save(me);
    return { avatarUrl: me.avatarUrl, mime: info.mime, size: row.size, width: info.width, height: info.height };
  }

  async remove(me: User) {
    const existing = await this.avatars.findOne({ where: { userId: me.id } });
    await this.avatars.delete({ userId: me.id });
    await removeUpload(existing?.filePath); // 删记录同步删文件
    // 只清自己上传的头像地址；外链 avatarUrl（用户手填）不动
    if (me.avatarUrl?.startsWith(`/api/users/${me.id}/avatar`) || me.avatarUrl?.startsWith('/uploads/avatars/')) {
      me.avatarUrl = null;
      await this.users.save(me);
    }
    return { ok: true, avatarUrl: me.avatarUrl };
  }

  async get(userId: number): Promise<{ mime: string; data: Buffer; updatedAt: Date }> {
    const row = await this.avatars.findOne({ where: { userId } });
    if (!row) throw new NotFoundException('该用户未上传头像');
    let data: Buffer;
    try { data = await readUpload(row.filePath); }
    catch { throw new NotFoundException('头像文件不存在'); }
    return { mime: row.mime, data, updatedAt: row.updatedAt };
  }
}
