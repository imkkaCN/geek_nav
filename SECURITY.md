# 安全说明

GeekNav 能管理 Docker 与服务器终端，部署时请按高权限面板对待。

## 部署基线

- 面板只走 HTTPS；`COOKIE_SECURE=true`，经反代/CDN 时 `TRUST_PROXY=1`、`CORS_ORIGINS` 只填正式域名。
- `MASTER_KEY` 与数据库备份分开保存；丢失后已加密的服务器凭据无法解密。
- 写操作与终端默认关闭（`OPS_WRITE_ENABLED` / `OPS_TERMINAL_ENABLED`），按需开启；本机 Docker socket（`OPS_ALLOW_LOCAL_SOCKET`）开启等于把宿主机 Docker 交给登录用户。
- Agent 反连地址 `AGENT_PUBLIC_URL` 必须直连；`ws://` 为明文，公网部署建议 `wss://`（正规 TLS 证书）。
- 外部 MySQL/Redis 使用独立库、独立账号、独立 Redis db index + key 前缀；不要把数据库端口暴露公网。
- `.env` 权限设为 600；OAuth/SMTP/Resend 密钥只放部署机，不进仓库。

## 报告漏洞

请勿在公开 Issue 中贴密钥、token、服务器地址或可复现的未修复漏洞细节。
联系作者：imkkaCN（[GitHub](https://github.com/imkkaCN) · [作者主页](https://hexkk.com)），
或公开联系邮箱 support@imkka.cn。
