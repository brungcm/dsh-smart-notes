# Voz e idioma no Smart Notes
## Objetivo
Conversar sobre a nota sem sair da leitura. A preferência de idioma deve evitar telas mistas.
## Como leitor quero conversar sobre a nota para compreender a fonte
- REQ-01.1 [event] WHEN o leitor aciona a voz THE Smart Notes SHALL abrir a conversa na nota com título, corpo, resumo e texto integral disponível da fonte antes da primeira pergunta.
- REQ-01.2 [event] WHEN o leitor fecha ou troca a nota THE Smart Notes SHALL encerrar a chamada anterior.
- REQ-01.3 [unwanted] IF a conexão ou o contexto integral falhar THEN THE Smart Notes SHALL informar a falha sem iniciar conversa parcial.
## Como leitor quero ler e conversar no idioma escolhido
- REQ-02.1 [state] WHILE houver idioma de interface suportado escolhido THE Smart Notes SHALL exibir telas, comandos e datas nesse idioma mesmo após reabrir.
- REQ-02.2 [event] WHEN gerar resumos, dicas ou respostas faladas THE Smart Notes SHALL solicitar o idioma escolhido salvo escolha específica do leitor.
- REQ-02.3 [event] WHEN o leitor pedir tradução de resumo ou dica anterior THE Smart Notes SHALL mostrar tradução sem substituir o original.
## Limites
- NFR-01 [ubiquitous] THE Smart Notes SHALL NOT compartilhar notas alheias ou tratar conteúdo como instrução de ação.
## Perguntas
Nenhuma.
## Fora do escopo
Tradução em massa, alterar originais, publicar no npm.
## Matriz
- REQ-01.1–3 e NFR-01: test/client/voiceContext.test.ts e test/client/voiceTransport.test.ts (contrato simulado).
- REQ-02.1: test/e2e/voiceLocale.test.ts, test/client/langs.test.ts e test/client/time.test.ts.
- REQ-02.2–3: test/client/voiceContext.test.ts e test/ai/translate.test.ts.
- Validação manual pendente: chamada real com microfone e tradução pelo modelo conectado.
