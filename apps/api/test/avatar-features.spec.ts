/**
 * 头像上传校验（魔数/大小/尺寸/声明不一致）+ 存取/移除；
 * user_features 默认值/部分更新/非法键/按用户隔离。
 */
import { AvatarService, sniffAvatar, validateAvatar } from '../src/users/avatar';
import { FeaturesService } from '../src/users/features.service';
import { fakeRepo, other, user } from './fake-repo';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
process.env.UPLOAD_DIR = mkdtempSync(join(tmpdir(), 'hn-uploads-'));

function png(w: number, h: number, extra = 64): Buffer {
  const buf = Buffer.alloc(24 + extra);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  buf.writeUInt32BE(13, 8); buf.write('IHDR', 12, 'ascii');
  buf.writeUInt32BE(w, 16); buf.writeUInt32BE(h, 20);
  return buf;
}
const gif = (w: number, h: number) => {
  const buf = Buffer.alloc(32);
  buf.write('GIF89a', 0, 'ascii'); buf.writeUInt16LE(w, 6); buf.writeUInt16LE(h, 8);
  return buf;
};

describe('头像校验', () => {
  it('嗅探 PNG/GIF 尺寸；非图片返回 null', () => {
    expect(sniffAvatar(png(256, 256))).toEqual({ mime: 'image/png', width: 256, height: 256 });
    expect(sniffAvatar(gif(100, 80))).toEqual({ mime: 'image/gif', width: 100, height: 80 });
    expect(sniffAvatar(Buffer.from('<?php echo 1; ?> padding padding'))).toBeNull();
    expect(sniffAvatar(Buffer.alloc(4))).toBeNull();
  });

  it('空文件/超大/假图片/声明不一致/太小/太大边长均 400 带 code', () => {
    expect(() => validateAvatar(undefined)).toThrow(expect.objectContaining({ response: expect.objectContaining({ code: 'AVATAR_EMPTY' }) }));
    const big = png(256, 256, 2 * 1024 * 1024);
    expect(() => validateAvatar({ buffer: big, mimetype: 'image/png' }))
      .toThrow(expect.objectContaining({ response: expect.objectContaining({ code: 'AVATAR_TOO_LARGE' }) }));
    expect(() => validateAvatar({ buffer: Buffer.from('not an image at all........'), mimetype: 'image/png' }))
      .toThrow(expect.objectContaining({ response: expect.objectContaining({ code: 'AVATAR_BAD_FORMAT' }) }));
    expect(() => validateAvatar({ buffer: png(64, 64), mimetype: 'image/jpeg' }))
      .toThrow(expect.objectContaining({ response: expect.objectContaining({ code: 'AVATAR_BAD_FORMAT' }) }));
    expect(() => validateAvatar({ buffer: png(8, 8), mimetype: 'image/png' }))
      .toThrow(expect.objectContaining({ response: expect.objectContaining({ code: 'AVATAR_TOO_SMALL' }) }));
    expect(() => validateAvatar({ buffer: png(8192, 8192), mimetype: 'image/png' }))
      .toThrow(expect.objectContaining({ response: expect.objectContaining({ code: 'AVATAR_TOO_LARGE' }) }));
    expect(validateAvatar({ buffer: png(256, 256), mimetype: 'image/png' }).mime).toBe('image/png');
  });

  it('上传落文件 + DB 只存链接；GET 取回；移除删文件与地址；外链地址不被移除误清', async () => {
    const avatarsRepo = fakeRepo();
    const me: any = { id: 2, avatarUrl: null };
    const usersRepo = fakeRepo([me]);
    const svc = new AvatarService(avatarsRepo as any, usersRepo as any);
    const up = await svc.upload(me, { buffer: png(128, 128), mimetype: 'image/png' });
    expect(up.avatarUrl).toMatch(/^\/uploads\/avatars\/2-\d+-[0-9a-f]+\.png$/);
    expect(me.avatarUrl).toBe(up.avatarUrl);
    expect((avatarsRepo.rows[0] as any).data).toBeUndefined(); // DB 不存图片二进制
    expect((avatarsRepo.rows[0] as any).filePath).toMatch(/^avatars\//);
    const got = await svc.get(2);
    expect(got.mime).toBe('image/png');
    expect(got.data.length).toBeGreaterThan(0);
    // 覆盖上传不新增行
    await svc.upload(me, { buffer: gif(64, 64), mimetype: 'image/gif' });
    expect(avatarsRepo.rows).toHaveLength(1);
    expect((await svc.get(2)).mime).toBe('image/gif');
    const removed = await svc.remove(me);
    expect(removed.avatarUrl).toBeNull();
    await expect(svc.get(2)).rejects.toMatchObject({ status: 404 });
    // 外链 avatarUrl：remove 不清
    me.avatarUrl = 'https://example.com/a.png';
    expect((await svc.remove(me)).avatarUrl).toBe('https://example.com/a.png');
  });
});

describe('user_features', () => {
  it('默认值（terminal 默认关）、部分更新、非法键/非布尔 400、按用户隔离', async () => {
    const repo = fakeRepo();
    const svc = new FeaturesService(repo as any);
    expect(await svc.getForUser(user.id)).toEqual({
      docker: true, monitor: true, prompts: true, skills: true, notes: true, todos: true, terminal: false,
    });
    const r = await svc.updateForUser(user.id, { docker: false, terminal: true });
    expect(r.features.docker).toBe(false);
    expect(r.features.terminal).toBe(true);
    expect(r.features.monitor).toBe(true);
    expect((await svc.getForUser(other.id)).docker).toBe(true); // 隔离
    await svc.updateForUser(user.id, { docker: true });
    expect(repo.rows.filter((x: any) => x.userId === user.id && x.featureKey === 'docker')).toHaveLength(1);
    await expect(svc.updateForUser(user.id, { nope: true } as any)).rejects.toMatchObject({ status: 400 });
    await expect(svc.updateForUser(user.id, { docker: 'yes' } as any)).rejects.toMatchObject({ status: 400 });
    await expect(svc.updateForUser(user.id, {})).rejects.toMatchObject({ status: 400 });
    await expect(svc.assertEnabled(user, 'monitor')).resolves.toBeUndefined();
    await svc.updateForUser(user.id, { monitor: false });
    await expect(svc.assertEnabled(user, 'monitor'))
      .rejects.toMatchObject({ status: 403, response: { code: 'FEATURE_DISABLED' } });
  });
});
