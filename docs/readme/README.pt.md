[ 简体中文 ](../../README.md) | [ English ](README.en.md) | [ 日本語 ](README.ja.md) | [ 한국어 ](README.ko.md) | [ Español ](README.es.md) | [ Français ](README.fr.md) | [ Deutsch ](README.de.md) | **Português** | [ Русский ](README.ru.md)

<p align="center"><img src="../../apps/web-react/public/logo-dark.png#gh-dark-mode-only" width="96" alt="GeekNav logo"><img src="../../apps/web-react/public/logo-light.png#gh-light-mode-only" width="96" alt="GeekNav logo"></p>

# GeekNav · 极客导航

[![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)](../../compose.yml)
[![React](https://img.shields.io/badge/React-TypeScript-61DAFB?logo=react&logoColor=black)](../../apps/web-react)
[![NestJS](https://img.shields.io/badge/NestJS-API-E0234E?logo=nestjs&logoColor=white)](../../apps/api)
[![MySQL](https://img.shields.io/badge/MySQL-5.7%2B-4479A1?logo=mysql&logoColor=white)](../../.env.example)

Painel de navegação auto-hospedado para servidores e NAS, com gestão Docker e monitorização — a sua página inicial.

> [!IMPORTANT]
> O projeto está a ser preparado para código aberto; o repositório ainda não é público e funções/implantação podem mudar entre versões.

## 😎 Funcionalidades

- 🍉 Interface mínima a preto e branco, tema escuro/claro/sistema, móvel
- 🧭 Grupos + pastas, arrastar para ordenar, menus de contexto, premir longamente para editar
- 🔀 Endereços LAN / WAN com troca num clique e estado dos links
- 🌐 Recursos públicos + privados com isolamento multiutilizador; o público pode ser ocultado por utilizador
- 🔍 A pesquisa executa o motor escolhido com Enter; importação de favoritos do navegador
- 🐳 Gestão Docker: contentores / Compose, registos, terminal, implantação
- 📈 Monitorização de servidores e serviços: gráficos CPU/memória/disco/rede, semáforos, canais de alerta
- 🤖 Agente com ligação inversa ou SSH, instalação num comando, níveis de capacidade
- 🧩 Prompts / Skills / Notas / Tarefas em cartões e lista
- 🔐 Código por e-mail, Google, GitHub e Passkey (conta automática, sem registo)
- 🌍 Interface em 9 idiomas

## 🖼️ Capturas de ecrã

| Desktop Dark | Desktop Light | Mobile |
| --- | --- | --- |
| ![GeekNav dark](../assets/home-dark.png) | ![GeekNav light](../assets/home-light.png) | <img src="../assets/home-mobile.png" width="220" alt="GeekNav mobile"> |

## 🐳 Implantação

Implantação num único contentor (frontend + API numa porta); base de dados e Redis usam as suas instâncias existentes (MySQL 5.7+ / Redis, base e conta dedicadas):

```bash
cp .env.example .env   # MySQL / Redis / MASTER_KEY / AGENT_PUBLIC_URL ...
docker compose up -d --build
```

- O domínio do painel pode ficar atrás de um CDN; o endereço do agente `AGENT_PUBLIC_URL` deve ser direto, nunca via CDN (ver `.env.example`).
- Escrita / terminal desativados por omissão; ative `OPS_WRITE_ENABLED` / `OPS_TERMINAL_ENABLED` no `.env` se necessário.
- Socket Docker local desativado por omissão; `OPS_ALLOW_LOCAL_SOCKET=true` se preciso.
- `MASTER_KEY` cifra credenciais de servidores — guarde-a separada das cópias da base de dados.

## 🎨 Personalização do site

O administrador pode alterar título, subtítulo, ícone, favicon (com envio), rodapé, números de registo, contacto e o interruptor/API hitokoto em Perfil → Admin → Definições do site. O crédito do repositório GeekNav e da página do autor no fim do rodapé não pode ser removido nem editado por agora.

## 🧱 Estrutura do projeto

- `apps/web-react` — React + TypeScript + Tailwind + UI de três camadas shadcn/Animate/Cult
- `apps/api` — NestJS + TypeORM (MySQL) + Redis; agente com ligação inversa (Python / binário estático Go)

## 🏖️ Comunidade e autor

Autor：**imkkaCN** · [Repositório](https://github.com/imkkaCN/geek_nav) · [Página do autor](https://hexkk.com)

## ❤️ Agradecimentos

A forma de navegação inspirou-se em painéis auto-hospedados como o [Sun-Panel](https://github.com/hslr-s/sun-panel).

## 📄 Licença

Por decidir; será publicada com o repositório na abertura do código.
