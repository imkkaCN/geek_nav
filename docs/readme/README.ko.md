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

셀프호스팅 내비게이션. AI가 컬렉션(북마크 / 프롬프트 / Skill / 할 일 / 지식 베이스)을 관리하고, 서버와 Docker 모니터링도 함께합니다.

🌐 데모 사이트: [nav.imkka.cn](https://nav.imkka.cn) · [공개 상태 페이지](https://nav.imkka.cn/status/imkka)

## 😎 기능

- 🤖 **AI가 컬렉션 관리**: 세 가지 방법 중 하나 — 붙여넣기 가져오기(채팅 AI, 무료·토큰 불필요), 내장 어시스턴트(자기 모델 Key로 사이트 내 대화), 토큰 + Skill(Muse / Trae 등 AI 도구가 직접 읽기/쓰기)
- 🛟 **정리가 틀려도 복원 가능**: 대량 쓰기 전 자동 스냅샷, 원클릭 복원. 멱등 가져오기로 재시도해도 중복 없음. 토큰은 다섯 가지 컬렉션만, 서버 관련은 절대 열리지 않음
- 🧩 **다섯 가지를 한 사이트에**: 북마크 / 프롬프트 / Skill / 할 일 / 지식 베이스. 상세 보기, 통합 검색
- 📦 **Skill 전체 패키지 저장**: GitHub 링크로 scripts 포함 소스 전체 가져오기, 파일 트리로 코드 보기, 업데이트 확인으로 차이 보기, 로컬 설치된 Skill 원클릭 동기화
- 🧭 그룹 + 다단계 폴더, 그리드/폴더 보기 전환, 드래그 정렬, 브라우저 북마크 대량 가져오기
- 🐳 서버와 Docker 모니터링: 상태·로그·터미널·알림·공개 상태 페이지. Agent 역연결, 원커맨드 설치
- 🔐 멀티유저 분리, 로컬 로그인 / Google / GitHub / Passkey / OIDC SSO
- 🍉 흑백 미니멀 UI, 다크/라이트, 모바일 대응, UI 9개 언어
- 🫧 **리퀴드 글래스 UI**: 굴절 글래스 + 애니메이션 배경화면(오로라/레트로 픽셀/광선/파도/산/단색/업로드), 설정에서 글래스 끄기 가능; 내비 전용 / 내비+콘텐츠 / 전체 3가지 프리셋과 첫 실행 가이드
- ⏰ **알림 누락 없음**: 할 일 마감 알림(사전 시간 설정, 알림 채널로 한 번만 발송); 서비스 모니터링에 SSL 인증서 남은 일수 표시, 하루 한 번 확인하고 만료 전 경고
- 📱 **PWA 설치 지원**: 설정의 「앱 설치」로 홈 화면에 추가해 전체 화면 사용
- 🛠️ **관리자 패널 분리**: 사이트 / 로그인 / 메일 / 사용자 / 감사; OIDC·Google/GitHub·메일 발송·가입 허용은 관리자 화면에서 설정해 저장 즉시 적용, 환경 변수 불필요
- 🚀 원커맨드 제로 설정 배포: SQLite + 내장 Redis, 단일 컨테이너

## 🖼️ 미리보기

| Desktop Dark | Desktop Light | Mobile |
| --- | --- | --- |
| ![GeekNav dark](../assets/home-dark.png) | ![GeekNav light](../assets/home-light.png) | ![GeekNav mobile](../assets/home-mobile.png) |

| AI 연동 | Skill 소스 전체 |
| --- | --- |
| ![AI 연동](../assets/ai-dialog.png) | ![Skill 파일 트리](../assets/skill-files.png) |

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

상단 바의 「AI 接入」→ API 토큰에서 토큰을 만드세요(지식 베이스 / 북마크 / 프롬프트 / Skill / 할 일 다섯 가지를 체크해 선택, 유효기간 7/30/60/90일·사용자 지정·무기한, 서버 관련은 절대 열리지 않음). AI가 정리하게 하는 방법은 세 가지, 맞는 하나를 고르세요:

1. **붙여넣기 가져오기(채팅 AI)**: Skill을 설치할 수 없는 채팅 AI용. 안내 문구를 복사해 정리시키고, 결과를 붙여넣어 미리보기 확인 후 쓰기. 무료·토큰 불필요. 또는 **내장 어시스턴트**: 자기 모델 Key를 넣어 사이트 안에서 바로 대화, 쓰기 전 확인 카드.
2. **API 문서 원클릭 복사**: 전체 문서+사용법을 복사해 AI 도구에 붙여넣고 토큰을 주면 바로 호출할 수 있습니다. 만든 직후에는 실제 토큰이 들어간 버전도 복사 가능.
3. **Skill 설치**: [`skills/geeknav`](../../skills/geeknav) 다운로드(사이트 내 토큰 화면에서 zip도 가능), AI 도구의 skills 디렉터리에 두고 환경 변수 `GEEKNAV_BASE_URL` / `GEEKNAV_TOKEN` 설정. 링크·할 일·문서를 주고 「nav에 정리해줘」라고 하면 분류·복제 제거해 다섯 가지에 대량 쓰기. 로컬 설치된 Skill은 `scripts/geeknav.py sync-skills`로 소스 전체(SKILL.md + scripts 등) 동기화, 상세 페이지 파일 트리에서 소스 보기·zip 내보내기 가능.

대량 쓰기 전에는 자동으로 스냅샷을 저장하므로, 정리가 틀려도 원클릭으로 복원할 수 있습니다. 가져오기는 멱등해 재시도해도 중복되지 않습니다.

사용 예시는 [AI 연동 가이드](../ai-guide.md)(중국어), API 상세는 [Personal Content API](../knowledge-base-api.en.md)(영어) 참조.

## 🗺️ 로드맵 (계획 중)

v0.5.0 이후 계획 중인 기능으로, **일정과 순서는 약속하지 않습니다**. 자세한 내용은 [ROADMAP.md](../../ROADMAP.md)(중국어)를 참고하세요. AI 정리 미리보기 확인, 브라우저 확장 원클릭 저장, 원격 MCP, 시맨틱 검색/Q&A, 죽은 링크 검사, 중복 병합 제안, 일일 요약, Raindrop/Notion/Obsidian 가져오기, AI 작업 타임라인.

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
