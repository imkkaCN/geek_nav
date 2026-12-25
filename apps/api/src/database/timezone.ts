/**
 * 时区全链路约定（2026-12-24 注册时间显示 +8h bug 根因）：
 * MySQL 会话 time_zone=+08:00，DATETIME 列存的是 Asia/Shanghai 墙钟时间
 * （如注册 08:19 存 '2026-12-24 08:19:08'）。容器默认 UTC 时 mysql2
 * timezone='local' 会把墙钟当 UTC 解析成 08:19Z，前端按北京时间再 +8
 * 显示成 16:19。修复：驱动显式 timezone='+08:00' 按墙钟解析/格式化，
 * 容器 TZ=Asia/Shanghai（Dockerfile/compose），API 输出真实时刻 ISO，
 * 前端按浏览器本地时区显示。存量行无需迁移，解析口径修正后即正确。
 */
export const DB_TIMEZONE = '+08:00';
export const APP_TIMEZONE = 'Asia/Shanghai';
