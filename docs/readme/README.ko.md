[ 简体中文 ](../../README.md) | [ English ](README.en.md) | [ 日本語 ](README.ja.md) | **한국어** | [ Español ](README.es.md) | [ Français ](README.fr.md) | [ Deutsch ](README.de.md) | [ Português ](README.pt.md) | [ Русский ](README.ru.md)

<div align="center">

![GeekNav logo](../assets/logo-dark.png)

</div>

# GeekNav

[![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)](../../compose.yml)
[![React](https://img.shields.io/badge/React-TypeScript-61DAFB?logo=react&logoColor=black)](../../apps/web-react)
[![NestJS](https://img.shields.io/badge/NestJS-API-E0234E?logo=nestjs&logoColor=white)](../../apps/api)
[![SQLite](https://img.shields.io/badge/SQLite-default-003B57?logo=sqlite&logoColor=white)](../deployment.md)
[![MySQL](https://img.shields.io/badge/MySQL-optional-4479A1?logo=mysql&logoColor=white)](../deployment.md)

Docker 관리와 모니터링을 갖춘 셀프호스팅 서버 / NAS 내비게이션 패널. 브라우저 홈페이지로 쓰세요.

> [!IMPORTANT]
> 오픈소스 공개를 준비 중입니다. 저장소는 아직 비공개이며 기능과 배포 방식은 버전마다 바뀔 수 있습니다.

🌐 데모 사이트: [nav.imkka.cn](https://nav.imkka.cn) · [공개 상태 페이지](https://nav.imkka.cn/status/imkka)

## 😎 기능

- 🍉 흑백 미니멀 UI, 다크/라이트, 모바일 대응
- 🧭 그룹 + 폴더, 드래그 정렬, 길게 눌러 편집
- 🔀 LAN / WAN 이중 주소 원클릭 전환
- 🌐 공개 + 비공개 리소스, 멀티유저 분리
- 🔍 웹 검색, 브라우저 북마크 가져오기
- 🐳 Docker 관리: 시작/중지, 로그, 터미널, 배포
- 📈 서버와 서비스 모니터링, 알림, 공개 상태 페이지
- 🤖 Agent 역연결 또는 SSH, 원커맨드 설치
- 🧩 프롬프트 / Skill / 메모 / 할 일
- 🔐 로컬 로그인 또는 OIDC SSO, UI 9개 언어

## 🖼️ 미리보기

| Desktop Dark | Desktop Light | Mobile |
| --- | --- | --- |
| ![GeekNav dark](../assets/home-dark.png) | ![GeekNav light](../assets/home-light.png) | ![GeekNav mobile](../assets/home-mobile.png) |

## 🐳 빠른 배포

기본 제로 설정: SQLite + 내장 Redis, `.env` 불필요. 관리자를 설정하지 않으면 자동 생성되어 로그에 출력됩니다. <http://127.0.0.1:2027> 을 여세요.

### 원클릭 설치 스크립트 (권장)

```bash
curl -fsSLO https://raw.githubusercontent.com/imkkaCN/geek_nav/main/install.sh
sh install.sh
```

### Docker Compose

```bash
mkdir -p geeknav && cd geeknav
curl -fsSLO https://raw.githubusercontent.com/imkkaCN/geek_nav/main/compose.yml
docker compose up -d
```

### 단일 컨테이너 (docker run)

```bash
docker run -d --name geeknav --restart unless-stopped \
  -p 2027:2027 -v geeknav-data:/data \
  ghcr.io/imkkacn/geek_nav:latest
```

## 🔐 인증

로컬 로그인(이메일 비밀번호 / 이메일 코드 / Google / GitHub / Passkey) 또는 OIDC SSO(`OIDC_ISSUER` / `OIDC_CLIENT_ID` / `OIDC_CLIENT_SECRET` / `OIDC_REDIRECT_URI` 네 항목이 모두 있을 때만 활성화, 콜백 `/api/auth/oidc/callback`). 자세한 내용은 [배포 문서](../deployment.md) 참조.

## 🤖 AI 연동

AI가 정리하게 하는 세 가지 방법 중 하나를 고르세요: 채팅 AI용 **붙여넣기 가져오기**(무료·토큰 불필요), **내장 어시스턴트**(자기 모델 Key로 사이트 내 대화, 쓰기 전 확인), AI 도구용 **API 토큰 / Skill**(권한 토큰, API 문서 원클릭 복사, Skill 설치, 로컬 Skill 소스 전체 동기화). 대량 쓰기는 자동 스냅샷과 멱등성을 지원합니다.

## 📚 문서

- [Deployment](../deployment.md) · [Architecture](../architecture.md) · [Development](../development.md)
- [Contributing](../../CONTRIBUTING.md) · [Security](../../SECURITY.md) · [Changelog](../../CHANGELOG.md)

## ❤️ 감사

형태와 기능은 아래 오픈소스 프로젝트를 참고했고 코드는 독립 구현입니다:

- [Sun-Panel](https://github.com/hslr-s/sun-panel)
- [Nezha（哪吒监控）](https://github.com/naiba/nezha)
- [Uptime Kuma](https://github.com/louislam/uptime-kuma)

UI 기반 [shadcn/ui](https://ui.shadcn.com)、[Animate UI](https://animate-ui.com)、[Cult UI](https://www.cult-ui.com)、[Radix UI](https://www.radix-ui.com)、[Motion](https://motion.dev)、[Lucide](https://lucide.dev)、[Tailwind CSS](https://tailwindcss.com)。

제작자: **imkkaCN** · [GitHub](https://github.com/imkkaCN) · [Repository](https://github.com/imkkaCN/geek_nav) · [Homepage](https://imkka.cn)

## 📄 라이선스

[Apache License 2.0](../../LICENSE) © 2026 imkkaCN
