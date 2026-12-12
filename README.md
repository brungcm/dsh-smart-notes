# DSH Smart Notes

[English](docs/en.md) · [简体中文](docs/zh.md) · [Instalar](#instalação-e-requisitos) · [MIT](LICENSE)

**Do artigo à nota que explica uma decisão do projeto.** Guarde a fonte, escreva o que importa e ligue a ideia a outras notas sem sair do DSH.

Plugin de notas inteligentes para a Web GUI do DeepSeek Harness (DSH). Transforma links, arquivos e texto em notas pesquisáveis, resumos com fontes, relações entre ideias e dicas ligadas aos seus projetos. Esta documentação descreve a versão **0.1.0** com artefatos compilados em lib/.

> **Privacidade primeiro:** as capturas deste README são ilustrativas, feitas com dados simulados do harness.

![Quadro de notas](docs/board.png)

## Sumário

- [Visão geral](#visão-geral)
- [Tutorial rápido](#tutorial-rápido)
- [Adicionar e processar conteúdo](#adicionar-e-processar-conteúdo)
- [Organizar e encontrar notas](#organizar-e-encontrar-notas)
- [Resumo, fontes e exportação](#resumo-fontes-e-exportação)
- [Grafo e dicas de projetos](#grafo-e-dicas-de-projetos)
- [Privacidade e segurança](#privacidade-e-segurança)
- [Instalação e requisitos](#instalação-e-requisitos)
- [FAQ](#faq)

## Visão geral

O Smart Notes oferece quadro estilo Google Keep (cartões, cores, fixação, labels, checklist, arquivamento e lixeira), leitura automática de YouTube, X, Instagram, artigos e arquivos PDF, DOCX, PPTX, XLSX, CSV, TXT, Markdown e HTML (até 50 MB), além de resumos configuráveis por objetivo, idioma, tamanho, modelo LLM e frameworks Cornell, Outline, Mind Mapping, Charting, Sentence, Boxing e Zettelkasten. Também oferece evidências por timestamp/página/seção, wikilinks, backlinks, relações sugeridas, grafo e dicas ligadas a projetos. A interface cobre inglês, chinês, japonês, espanhol, francês, alemão, russo e português brasileiro.

## Tutorial rápido

1. Na Web GUI do DSH, selecione **Smart notes** na barra lateral.
2. Clique em **Take a note**, escreva título opcional e contexto.
3. Cole um link ou arraste um arquivo; escolha objetivo, idioma, tamanho, framework e modelo, se quiser.
4. Aguarde **queued → reading → summarizing → ready**.
5. Abra o cartão para ver sumário executivo, resumo estruturado, fontes, conteúdo extraído, relações e dicas.

A nota é salva automaticamente após uma pausa de digitação. Texto sem fonte com pelo menos 150 palavras também pode ser resumido.

Experimente criar uma nota chamada **Cache** e escrever `[[Cache]]` em uma segunda nota chamada **Desempenho**. Abra o grafo para verificar a conexão.

## Adicionar e processar conteúdo

URLs HTTP(S) são classificadas como YouTube, X, Instagram, artigo/blog ou página genérica. Links repetidos mostram a nota existente; **Add anyway** permite duplicar conscientemente. Cada nota aceita até 10 fontes.

- YouTube tenta legendas manuais, automáticas, traduzidas e transcrição local.
- X e Instagram leem conteúdo público, imagens, carrosséis e vídeos acessíveis sem login.
- Artigos extraem título, autor, data e texto principal, removendo navegação, anúncios e comentários.
- Arquivos aceitos: PDF, DOCX, PPTX, XLSX, CSV, TXT, Markdown e HTML. Arquivos acima de 50 MB são recusados. PDF sem camada de texto aparece como **no text** (sem OCR no v1).

Falhas mostram o motivo e oferecem **Retry** ou **Paste content**.

## Organizar e encontrar notas

Fixe notas para mantê-las no topo; use cores, labels e checklist. A busca cobre título, corpo, conteúdo extraído e resumo, ignorando maiúsculas e acentos. Combine filtros de fonte e label. **Archive** remove do quadro sem apagar; **Trash** pede confirmação e remove definitivamente após 30 dias.

## Resumo, fontes e exportação

O sumário executivo tem até 80 palavras. O restante respeita o intervalo escolhido, sem inventar conteúdo quando a fonte é curta. O objetivo aparece em **For your objective**. O resumo é somente leitura: ajuste opções e confirme **Regenerate**. **Export HTML** baixa arquivo autocontido, inclusive gráficos e diagramas.

## Grafo e dicas de projetos

![Grafo de relações](docs/graph.png)

Digite [[ no editor para inserir wikilinks e criar backlinks. **Graph** diferencia links do usuário e relações do agente; filtros permitem restringir por label, fonte ou projeto. Relações rejeitadas não são sugeridas novamente.

O índice considera workspaces, subprojetos e repositórios até três níveis. Lê apenas README, AGENTS.md, CLAUDE.md, manifestos e specs/*/spec.md, no máximo 64 KB por projeto. A aba **Tips** explica a relevância e indica aplicação concreta.

![Uso em tela móvel](docs/mobile.png)

## Privacidade e segurança

- SQLite, arquivos e imagens ficam em $DSH_HOME/smart-notes.
- Dados saem somente para a origem escolhida, players incorporados e o provedor do modelo LLM selecionado.
- Transcrição local usa o serviço speech-to-text do DSH quando disponível.
- O índice não lê .env*, *.pem, *.key, credentials*, id_rsa* nem padrões equivalentes.
- Exclua workspaces nas configurações antes de indexá-los. Use dados sintéticos nas capturas do harness.

## Instalação e requisitos

1. No perfil web do DSH, abra **Plugins → Add plugin**. Use a origem GitHub    `github:brungcm/dsh-smart-notes`. Como alternativa, no terminal:

   ```sh
   dsh plugin --profile web add github:brungcm/dsh-smart-notes
   ```

2. Revise as permissões e confirme. Siga a orientação de recarga do DSH para o seu perfil. Procure **Notas inteligentes** na barra lateral.
3. Antes de usar dados de trabalho, crie uma nota de teste e recarregue a página. Se não aparecer, confira o perfil e o registro de carregamento do plugin.

**Limites:** sites podem mudar ou bloquear acesso. Para posts longos do X, a tentativa adicional depende de configuração autorizada no ambiente do host (`DSH_SMART_NOTES_X_BEARER`). Sem ela, o texto público pode ficar incompleto. Cole o trecho que faltar. Não inclua credenciais em notas, issues ou no Git.

DSH 0.2.2 ou mais recente com Web GUI e Node.js 24 ou mais recente. O pacote contém lib/index.js, lib/worker.js, lib/client.js e recursos PDF. yt-dlp e ffmpeg são opcionais. Para a cópia extraída com lib já compilado, não é necessário npm ci nem recompilação para uso.

## Desenvolvimento e testes focados

```sh
npm ci --ignore-scripts
npm run typecheck
npm test
npm run build
# Opcional: DSH_ROOT deve conter node_modules/@deepseek-ai/dsh-client-ui-theme/src/styles
export DSH_ROOT=/caminho/do/dsh CHROME=/caminho/do/chrome
node test/harness/build.mjs && npm run test:e2e
```

Para contribuir, abra uma [issue](https://github.com/brungcm/dsh-smart-notes/issues) com versão do DSH, sistema, passos mínimos, resultado esperado e observado. Use apenas exemplos fictícios.

Referências para mantenedores: node build.mjs; npx tsc --noEmit; node --test 'test/client/board.test.ts' 'test/client/graph.test.ts'; node --test 'test/host/core.test.ts' 'test/knowledge/*.test.ts'; node --test 'test/e2e/board.test.ts' 'test/e2e/graph.test.ts'. Fixtures são locais e não exigem rede.

## FAQ

**Envia notas para a nuvem?** O armazenamento padrão é local. Resumos, relações e dicas podem enviar texto, imagens e contexto dos projetos ao modelo configurado. Verifique a política do provedor.

**Funciona sem LLM?** Guardar, pesquisar, organizar e wikilinks funcionam; leitura e resumo automático dependem de modelo disponível.

**Por que não há transcrição?** Podem faltar legendas, transcrição local ou autenticação pública; o cartão explica e aceita conteúdo colado.

**Faz OCR?** Não no v1; PDFs sem camada de texto mostram no text.

**Posso editar o resumo?** Não diretamente; use Regenerate ou edite o corpo da nota.

**Qual o limite?** Dez fontes por nota e 50 MB por arquivo.

**Onde vejo a origem?** Cada ponto cita timestamp, página, seção ou parágrafo.

## Guias em outros idiomas

- [English quick guide](docs/en.md)
- [简体中文快速指南](docs/zh.md)

## Licença

MIT. Consulte THIRD_PARTY_NOTICES.md.
