import { MigrationInterface, QueryRunner } from 'typeorm';

/** 文件夹描述（2026-12-25）：folders.description，幂等加列；已知分类文件夹补默认描述（仅空值）。 */
export class FolderDescription1736700000000 implements MigrationInterface {
  name = 'FolderDescription1736700000000';
  async up(q: QueryRunner): Promise<void> {
    const rows = await q.query(
      `SELECT COUNT(*) AS c FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'folders' AND COLUMN_NAME = 'description'`);
    if (Number(rows[0]?.c ?? 0) === 0)
      await q.query(`ALTER TABLE folders ADD COLUMN description VARCHAR(512) NULL COMMENT '文件夹描述' AFTER name`);
    const defaults: Record<string, string> = {
      '基础设施': '路由、PVE 与网络入口',
      'NAS 与下载': '存储与下载服务',
      'Docker 服务': '容器化自托管服务',
      '我的站点': '自建工具与个人站',
      '搜索': '搜索引擎',
      'AI': 'AI 对话与模型',
      '视频': '视频与流媒体',
      '社交': '社交与社区',
      '购物': '电商购物',
      '开发': '开发工具与文档',
      '资讯': '新闻与资讯',
      '工具': '在线工具',
      '邮箱办公': '邮箱与办公协作',
      '音乐': '音乐与播客',
      '游戏': '游戏平台',
      '财经': '财经与行情',
      '生活出行': '生活服务与出行',
      '学习': '学习与课程',
      '设计': '设计资源与工具',
      '云服务': '云厂商与托管服务',
    };
    for (const [name, description] of Object.entries(defaults))
      await q.query(`UPDATE folders SET description = ? WHERE name = ? AND (description IS NULL OR description = '')`, [description, name]);
  }
  async down(): Promise<void> { /* 保留列 */ }
}
