# DSH Smart Notes — guia em português

[English](../README.md) · [简体中文](zh.md) · [MIT](../LICENSE)

**Do artigo à nota que explica uma decisão do projeto.** Guarde a fonte, escreva o que importa e ligue a ideia a outras notas sem sair do DSH.

Plugin de notas inteligentes para a Web GUI do DeepSeek Harness (DSH). Transforma links, arquivos e texto em notas pesquisáveis, resumos com fontes, relações entre ideias e dicas ligadas aos seus projetos. Esta documentação descreve a versão **0.1.0** com artefatos compilados em `lib/`.

> **Privacidade primeiro:** as capturas são ilustrativas e usam dados simulados.

![Quadro de notas](board.png)

## Tutorial rápido

1. Na Web GUI do DSH, selecione **Smart notes** na barra lateral.
2. Clique em **Take a note**, escreva título opcional e contexto.
3. Cole um link ou arraste um arquivo; escolha objetivo, idioma, tamanho, framework e modelo, se quiser.
4. Aguarde **queued → reading → summarizing → ready**.
5. Abra o cartão para ver sumário executivo, resumo estruturado, fontes, conteúdo extraído, relações e dicas.

A nota é salva automaticamente após uma pausa de digitação. Texto sem fonte com pelo menos 150 palavras também pode ser resumido.

## Adicionar, organizar e resumir

URLs HTTP(S) são classificadas como YouTube, X, Instagram, artigo/blog ou página genérica. Links repetidos mostram a nota existente; **Add anyway** permite duplicar conscientemente. Cada nota aceita até 10 fontes. São aceitos PDF, DOCX, PPTX, XLSX, CSV, TXT, Markdown e HTML até 50 MB. PDF sem camada de texto aparece como **no text**; v1 não faz OCR.

Fixe notas, use cores, labels e checklist, arquive ou envie para a lixeira. A busca cobre título, corpo, conteúdo extraído e resumo, ignorando maiúsculas e acentos. **Trash** pede confirmação e remove definitivamente após 30 dias.

O sumário executivo tem até 80 palavras. **Regenerate** aplica novamente as opções escolhidas. **Export HTML** baixa um arquivo autocontido, inclusive gráficos e diagramas.

## Grafo e dicas de projetos

![Grafo de relações](graph.png)

Digite `[[` no editor para inserir wikilinks e criar backlinks. **Graph** diferencia links do usuário e relações sugeridas; filtros restringem por label, fonte ou projeto. Relações rejeitadas não são sugeridas novamente.

O índice considera workspaces, subprojetos e repositórios até três níveis. Lê apenas README, AGENTS.md, CLAUDE.md, manifestos e `specs/*/spec.md`, no máximo 64 KB por projeto. A aba **Tips** explica a relevância e indica aplicação concreta.

## Privacidade e segurança

- SQLite, arquivos e imagens ficam em `$DSH_HOME/smart-notes` por padrão.
- Conteúdo pode sair para a origem escolhida, players incorporados e o provedor LLM selecionado, conforme a operação; consulte as políticas desses serviços.
- Transcrição local usa o serviço speech-to-text do DSH quando disponível.
- O índice não lê `.env*`, `*.pem`, `*.key`, `credentials*`, `id_rsa*` nem padrões equivalentes.
- Exclua workspaces nas configurações antes de indexá-los. Use dados sintéticos nas capturas e fixtures.
- Não inclua credenciais, tokens ou dados pessoais desnecessários em notas, issues ou no Git.

## Instalação e limites

Em **Plugins → Add plugin**, informe `dsh-smart-notes` ([npm](https://www.npmjs.com/package/dsh-smart-notes)). Para usar a versão da branch principal, informe `github:brungcm/dsh-smart-notes`. Pelo terminal:

```sh
dsh plugin --profile web add dsh-smart-notes
dsh plugin --profile web list
```

Revise as permissões e siga a orientação de recarga do seu perfil. A disponibilidade efetiva depende do ambiente local.

DSH 0.2.2 ou mais recente com Web GUI e Node.js 24 ou mais recente. yt-dlp e ffmpeg são opcionais. Sites podem mudar ou bloquear acesso. Para posts longos do X, uma tentativa adicional depende de configuração autorizada no host (`DSH_SMART_NOTES_X_BEARER`); sem ela, o conteúdo público pode ficar incompleto. Cole o trecho que faltar.

## FAQ

**Envia notas para a nuvem?** O armazenamento padrão é local. Resumos, relações e dicas podem enviar texto, imagens e contexto dos projetos ao modelo configurado. Verifique a política do provedor.

**Funciona sem LLM?** Guardar, pesquisar, organizar e wikilinks funcionam; leitura e resumo automático dependem de modelo disponível.

**Por que não há transcrição?** Podem faltar legendas, transcrição local ou autenticação pública; o cartão explica e aceita conteúdo colado.

**Faz OCR?** Não no v1; PDFs sem camada de texto mostram `no text`.

**Qual o limite?** Dez fontes por nota e 50 MB por arquivo.

**Onde vejo a origem?** Cada ponto cita timestamp, página, seção ou parágrafo quando a fonte fornece essa granularidade.

## Desenvolvimento e testes focados

```sh
npm ci --ignore-scripts
npm run typecheck
npm test
npm run build
```

Fixtures são locais e não exigem rede. Para contribuir, abra uma [issue](https://github.com/brungcm/dsh-smart-notes/issues) com dados fictícios e passos mínimos.

## Licença

MIT. Consulte [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md).
