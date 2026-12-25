import { NavService } from '../src/nav/nav.service';
import { matchSiteIconItem } from '../src/nav/site-icon';
import { fakeRepo, user } from './fake-repo';

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=', 'base64');
function svc(groups: any[] = [], items: any[] = []) {
  return new NavService(fakeRepo(groups) as any, fakeRepo(items) as any, fakeRepo() as any,
    fakeRepo() as any, fakeRepo() as any, {} as any);
}

describe('分组/标签图标上传与清空', () => {
  it('上传 PNG 返回 /uploads/nav-icons 链接', async () => {
    process.env.UPLOAD_DIR = '/tmp/geeknav-test-uploads';
    const r = await svc().uploadIcon(user, { buffer: png, mimetype: 'image/png' });
    expect(r.url).toMatch(/^\/uploads\/nav-icons\//);
    expect(r.mime).toBe('image/png');
  });
  it('非图片拒绝', async () => {
    await expect(svc().uploadIcon(user, { buffer: Buffer.from('not an image at all!!') }))
      .rejects.toThrow('只支持');
  });
  it('更新分组 icon 空串清除', async () => {
    const g = { id: 1, name: 'g', icon: '/uploads/nav-icons/a.png', visibility: 'private', ownerId: 2, sort: 0 };
    const out: any = await svc([g]).updateGroup(user, 1, { icon: '' });
    expect(out.icon).toBeNull();
  });
  it('更新标签 iconUrl 空串清除', async () => {
    const i = { id: 1, groupId: 1, title: 't', url: 'https://example.com', lanUrl: null, description: null, iconUrl: 'https://x/i.png', visibility: 'private', ownerId: 2, sort: 0 };
    const out: any = await svc([], [i]).updateItem(user, 1, { iconUrl: '' });
    expect(out.iconUrl).toBeNull();
  });
});

describe('site-icon 匹配不串站', () => {
  // 公共图标同经 favicon 代理站下发，icon origin 相同；目标是代理站本身时不能撞上排前面的站点
  const items = [
    { title: '微博', url: 'https://weibo.com', lanUrl: null, iconUrl: 'https://favicon.example.cn/api/download?url=weibo' },
    { title: '百度', url: 'https://www.baidu.com', lanUrl: null, iconUrl: 'https://icon.example.cn/icons/baidu.png' },
    { title: '图标提取', url: 'https://favicon.example.cn', lanUrl: null, iconUrl: null },
    { title: '图标库', url: 'https://icon.example.cn', lanUrl: 'http://192.168.1.12:50560', iconUrl: null },
  ];
  it('图标提取匹配自身而非微博', () => {
    expect(matchSiteIconItem(items, 'https://favicon.example.cn')?.title).toBe('图标提取');
  });
  it('图标库匹配自身而非百度', () => {
    expect(matchSiteIconItem(items, 'https://icon.example.cn')?.title).toBe('图标库');
  });
  it('icon 精确地址匹配对应站点', () => {
    expect(matchSiteIconItem(items, 'https://favicon.example.cn/api/download?url=weibo')?.title).toBe('微博');
  });
  it('仅 icon origin 相同不匹配（防 SSRF 串站）', () => {
    expect(matchSiteIconItem(items.slice(0, 2), 'https://favicon.example.cn/api/download?url=other')).toBeUndefined();
  });
});
