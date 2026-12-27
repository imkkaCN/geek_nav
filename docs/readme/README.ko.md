[ 简体中文 ](../../README.md) | [ English ](README.en.md) | [ 日本語 ](README.ja.md) | **한국어** | [ Español ](README.es.md) | [ Français ](README.fr.md) | [ Deutsch ](README.de.md) | [ Português ](README.pt.md) | [ Русский ](README.ru.md)

<p align="center"><img src="../../apps/web-react/public/logo-dark.png#gh-dark-mode-only" width="96" alt="GeekNav logo"><img src="../../apps/web-react/public/logo-light.png#gh-light-mode-only" width="96" alt="GeekNav logo"></p>

# GeekNav · 极客导航

[![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)](../../compose.yml)
[![React](https://img.shields.io/badge/React-TypeScript-61DAFB?logo=react&logoColor=black)](../../apps/web-react)
[![NestJS](https://img.shields.io/badge/NestJS-API-E0234E?logo=nestjs&logoColor=white)](../../apps/api)
[![MySQL](https://img.shields.io/badge/MySQL-5.7%2B-4479A1?logo=mysql&logoColor=white)](../../.env.example)

Docker 관리와 모니터링을 갖춘 셀프호스팅 서버 / NAS 내비게이션 패널, 브라우저 홈페이지.

> [!IMPORTANT]
> 오픈소스 공개를 준비 중이며 저장소는 아직 비공개입니다. 기능과 배포 방식은 버전에 따라 바뀔 수 있습니다.

## 😎 기능

- 🍉 흑백 미니멀 UI, 다크/라이트/시스템 테마, 모바일 지원
- 🧭 그룹 + 폴더, 드래그 정렬, 우클릭 메뉴, 길게 눌러 편집
- 🔀 LAN / WAN 이중 주소 원클릭 전환, 링크 상태 확인
- 🌐 공개 + 비공개 리소스 다중 사용자 격리, 공개 항목은 사용자별 숨김 가능
- 🔍 검색창 Enter 시 선택한 검색 엔진 실행, 브라우저 북마크 가져오기
- 🐳 Docker 관리: 컨테이너 / Compose 시작·중지, 로그, 터미널, 배포
- 📈 서버 및 서비스 모니터링: CPU/메모리/디스크/네트워크 그래프, 신호등, 알림 채널
- 🤖 Agent 역연결 또는 SSH로 서버 추가, 원커맨드 설치, 권한 등급
- 🧩 프롬프트 / Skill / 메모 / 할 일, 카드와 목록 보기
- 🔐 이메일 코드, Google, GitHub, Passkey 로그인(미가입 시 자동 생성)
- 🌍 UI 9개 언어 지원

## 🖼️ 미리보기

| Desktop Dark | Desktop Light | Mobile |
| --- | --- | --- |
| ![GeekNav dark](../assets/home-dark.png) | ![GeekNav light](../assets/home-light.png) | <img src="../assets/home-mobile.png" width="220" alt="GeekNav mobile"> |

## 🐳 배포

단일 컨테이너 배포(프런트엔드 + API 동일 포트). 데이터베이스와 Redis는 기존 인스턴스(MySQL 5.7+ / Redis, 전용 DB와 계정)를 사용합니다:

```bash
cp .env.example .env   # MySQL / Redis / MASTER_KEY / AGENT_PUBLIC_URL ...
docker compose up -d --build
```

- 패널 도메인은 CDN 뒤에 둘 수 있지만 Agent 주소 `AGENT_PUBLIC_URL`은 반드시 직접 연결해야 합니다(`.env.example` 참고).
- 쓰기 작업 / 터미널은 기본 비활성화. 필요 시 `.env`에서 `OPS_WRITE_ENABLED` / `OPS_TERMINAL_ENABLED` 활성화.
- 로컬 Docker 소켓은 기본 비활성화. 필요하면 `OPS_ALLOW_LOCAL_SOCKET=true`.
- `MASTER_KEY`는 서버 자격 증명 암호화용으로 DB 백업과 분리해 보관하세요.

## 🎨 사이트 사용자 지정

관리자는 개인 센터 → 관리자 → 사이트 설정에서 사이트 제목, 부제, 아이콘, 파비콘(업로드 가능), 푸터, 신고 번호, 연락처, 한마디 토글/API를 바꿀 수 있습니다. 푸터 맨 아래 GeekNav 저장소와 제작자 홈페이지 표기는 현재 삭제·수정할 수 없습니다.

## 🧱 프로젝트 구조

- `apps/web-react` — React + TypeScript + Tailwind + shadcn/Animate/Cult 3계층 UI
- `apps/api` — NestJS + TypeORM(MySQL) + Redis; Agent 역연결(Python / Go 정적 바이너리)

## 🏖️ 커뮤니티와 제작자

제작자：**imkkaCN** · [저장소](https://github.com/imkkaCN/geek_nav) · [제작자 홈페이지](https://hexkk.com)

## ❤️ 감사

내비게이션 형태는 [Sun-Panel](https://github.com/hslr-s/sun-panel) 등 훌륭한 셀프호스팅 패널을 참고했습니다.

## 📄 라이선스

미정. 정식 오픈소스 공개 시 저장소와 함께 발표합니다.
