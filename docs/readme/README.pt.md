[ 简体中文 ](../../README.md) | [ English ](README.en.md) | [ 日本語 ](README.ja.md) | [ 한국어 ](README.ko.md) | [ Español ](README.es.md) | [ Français ](README.fr.md) | [ Deutsch ](README.de.md) | **Português** | [ Русский ](README.ru.md)

<div align="center">

![GeekNav logo](../assets/logo-dark.png)

</div>

# GeekNav

[![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)](../../compose.yml)
[![React](https://img.shields.io/badge/React-TypeScript-61DAFB?logo=react&logoColor=black)](../../apps/web-react)
[![NestJS](https://img.shields.io/badge/NestJS-API-E0234E?logo=nestjs&logoColor=white)](../../apps/api)
[![SQLite](https://img.shields.io/badge/SQLite-default-003B57?logo=sqlite&logoColor=white)](../deployment.md)
[![MySQL](https://img.shields.io/badge/MySQL-optional-4479A1?logo=mysql&logoColor=white)](../deployment.md)

Navegação autoalojada em que a IA gere a sua coleção (favoritos / prompts / Skills / tarefas / base de conhecimento), com monitorização de servidores e Docker.

🌐 Demo ao vivo: [nav.imkka.cn](https://nav.imkka.cn) · [Página de status pública](https://nav.imkka.cn/status/imkka)

## 😎 Funcionalidades

- 🤖 **A IA gere a sua coleção**: três formas, escolha uma — importação por colagem (IA de chat, grátis e sem token), assistente integrado (a sua própria chave de modelo, chat no site), token + Skill (Muse / Trae e outras ferramentas de IA leem e escrevem diretamente)
- 🛟 **Organizou mal? Restaure**: snapshot automático antes de escritas em lote, restauro num clique; importação idempotente, repetir não duplica; o token só toca nas cinco coleções, nunca no servidor
- 🧩 **Cinco coleções num site**: favoritos / prompts / Skills / tarefas / base de conhecimento, detalhe ao clicar, pesquisa conjunta
- 📦 **Skills como pacotes completos**: importação do GitHub com o código de scripts incluído, leitura do código na árvore de ficheiros, verificação de atualizações e diferenças, sincronização das Skills locais num clique
- 🧭 Grupos + pastas multinível, vista em grelha/pasta, arrastar para ordenar, importação em massa dos favoritos do navegador
- 🐳 Monitorização de servidores e Docker: estado, logs, terminal, alertas, página de estado pública; agente com ligação inversa, instalação com um comando
- 🔐 Isolamento multiutilizador, início local / Google / GitHub / Passkey / OIDC SSO
- 🍉 UI minimalista a preto e branco, claro/escuro, telemóvel, 9 idiomas
- 🫧 **UI de vidro líquido**: vidro com refração + fundos animados (aurora / píxeis retro / raios / ondas / montanhas / cor sólida / a sua imagem), o vidro pode ser desligado para poupar energia; predefinições Só navegação / Navegação + conteúdo / Completo e guia inicial
- ⏰ **Nada escapa**: lembretes de prazo das tarefas (antecedência configurável, envio único pelos canais de alerta); os monitores mostram os dias restantes do certificado SSL, verificado uma vez por dia com aviso de expiração
- 📱 **PWA instalável**: «Instalar app» nas definições, adicione ao ecrã principal em ecrã inteiro
- 🛠️ **Administração dividida**: Site / Início de sessão / Correio / Utilizadores / Auditoria; OIDC, Google/GitHub, envio de correio e registo aberto configuram-se no painel e aplicam-se ao guardar, sem variáveis de ambiente
- 🚀 Implantação com um comando, zero configuração: SQLite + Redis integrado, um só contentor

## 🖼️ Pré-visualização

| Desktop Dark | Desktop Light | Mobile |
| --- | --- | --- |
| ![GeekNav dark](../assets/home-dark.png) | ![GeekNav light](../assets/home-light.png) | ![GeekNav mobile](../assets/home-mobile.png) |

| Integração com IA | Código completo de uma Skill |
| --- | --- |
| ![Integração com IA](../assets/ai-dialog.png) | ![Árvore de ficheiros de uma Skill](../assets/skill-files.png) |

## 🐳 Implantação rápida

Zero configuração por defeito: SQLite + Redis integrado, sem `.env`; o administrador é gerado automaticamente e impresso no log. Abra <http://127.0.0.1:2027>.

### Script de instalação com um clique (recomendado)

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

### Contentor único (docker run)

```bash
docker run -d --name geeknav --restart unless-stopped \
  -p 2027:2027 -v geeknav-data:/data \
  ghcr.io/imkkacn/geek_nav:latest
```

## 🔐 Autenticação

Início local (palavra-passe / código por e-mail / Google / GitHub / Passkey) ou OIDC SSO (só com `OIDC_ISSUER` / `OIDC_CLIENT_ID` / `OIDC_CLIENT_SECRET` / `OIDC_REDIRECT_URI`, callback `/api/auth/oidc/callback`). Detalhes no [guia de implantação](../deployment.md).

## 🤖 Integração com IA

Na barra superior, «AI 接入» → tokens de API: crie um token (assinale as coleções acessíveis entre base de conhecimento / favoritos / prompts / Skills / tarefas, validade de 7/30/60/90 dias, personalizada ou sem validade; o servidor nunca fica exposto). Três formas de a IA organizar o seu conteúdo, escolha uma:

1. **Importação por colagem (IA de chat)**: para IAs que não instalam Skills. Copie o texto-guia, deixe-a organizar, cole o resultado de volta e confirme a pré-visualização antes de escrever. Grátis, sem token. Ou o **assistente integrado**: a sua própria chave de modelo, chat dentro do site, cartão de confirmação antes de escrever.
2. **Copiar a documentação da API num clique**: documentação completa + instruções; cole numa ferramenta de IA, dê-lhe o token e ela chama diretamente. Logo após criar o token, pode copiar a versão com o token real incluído.
3. **Instalar a Skill**: descarregue [`skills/geeknav`](../../skills/geeknav) (ou o zip na zona de tokens), coloque-a no diretório de skills da sua ferramenta e defina `GEEKNAV_BASE_URL` / `GEEKNAV_TOKEN`. Passe-lhe ligações, tarefas ou documentos e diga «organiza isto no nav»: classifica, remove duplicados e escreve em lote nas cinco coleções. As suas Skills locais sincronizam como pacotes completos com `scripts/geeknav.py sync-skills` (SKILL.md + scripts e restante código); a página de detalhe mostra o código na árvore de ficheiros e exporta o zip.

Antes de cada escrita em lote é guardado um snapshot automático: se a organização correr mal, restaure num clique. A importação é idempotente, repetir não cria duplicados.

Exemplos de uso no [guia de integração com IA](../ai-guide.md) (em chinês); detalhe da API em [Personal Content API](../knowledge-base-api.en.md) (em inglês).

## 🗺️ Roteiro (planeado)

Funcionalidades previstas depois da v0.5.0, **sem datas nem ordem prometidas**. Detalhes em [ROADMAP.md](../../ROADMAP.md) (em chinês): pré-visualização de confirmação antes da reorganização por IA, extensão do navegador para guardar com um clique, MCP remoto, pesquisa semântica e perguntas, deteção de ligações mortas, sugestões de fusão de duplicados, resumo diário, importadores Raindrop/Notion/Obsidian e linha do tempo de operações de IA.

## 📚 Documentação

- [Deployment](../deployment.md) · [Architecture](../architecture.md) · [Development](../development.md)
- [Contributing](../../CONTRIBUTING.md) · [Security](../../SECURITY.md) · [Changelog](../../CHANGELOG.md)

## ❤️ Agradecimentos

Forma e funções inspiradas nestes projetos de código aberto; o código é uma implementação independente:

- [Sun-Panel](https://github.com/hslr-s/sun-panel)
- [Nezha（哪吒监控）](https://github.com/naiba/nezha)
- [Uptime Kuma](https://github.com/louislam/uptime-kuma)

UI construída com [shadcn/ui](https://ui.shadcn.com)、[Animate UI](https://animate-ui.com)、[Cult UI](https://www.cult-ui.com)、[Radix UI](https://www.radix-ui.com)、[Motion](https://motion.dev)、[Lucide](https://lucide.dev)、[Tailwind CSS](https://tailwindcss.com)。

Autor: **imkkaCN** · [GitHub](https://github.com/imkkaCN) · [Repository](https://github.com/imkkaCN/geek_nav) · [Homepage](https://imkka.cn)

## 📄 Licença

[Apache License 2.0](../../LICENSE) © 2026 imkkaCN
