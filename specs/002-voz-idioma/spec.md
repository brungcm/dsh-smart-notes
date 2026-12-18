# Voz e idioma no Smart Notes
## Objetivo
Conversar sobre a nota sem sair da leitura. A preferência de idioma deve evitar telas mistas.
## Como leitor quero conversar sobre a nota para compreender a fonte
- REQ-01.4 [event] WHEN clicar no ícone de microfone no rodapé do card fora da lixeira THE Smart Notes SHALL iniciar a conversa na nota selecionada (test/e2e/voiceLocale.test.ts).
- REQ-01.1 [event] WHEN o leitor aciona a voz THE Smart Notes SHALL abrir a conversa na nota com título, corpo, resumo e texto integral disponível da fonte antes da primeira pergunta.
- REQ-01.2 [event] WHEN o leitor fecha ou troca a nota THE Smart Notes SHALL encerrar a chamada anterior.
- REQ-01.3 [unwanted] IF a conexão ou o contexto integral falhar THEN THE Smart Notes SHALL informar a falha sem iniciar conversa parcial.
## Como leitor quero ler e conversar no idioma escolhido
- REQ-02.1 [state] WHILE houver idioma de interface suportado escolhido THE Smart Notes SHALL exibir telas, comandos e datas nesse idioma mesmo após reabrir.
- REQ-02.2 [event] WHEN gerar resumos, dicas ou respostas faladas THE Smart Notes SHALL solicitar o idioma escolhido salvo escolha específica do leitor.
- REQ-02.3 [event] WHEN o leitor pedir tradução de resumo ou dica anterior THE Smart Notes SHALL mostrar tradução sem substituir o original.
## Como autor quero transformar fala em alterações e tarefas
- REQ-03.1 [event] WHEN confirmar um acréscimo ou substituição por voz THE Smart Notes SHALL salvar a edição na nota aberta.
- REQ-03.2 [unwanted] IF a revisão mudou ou o trecho é ambíguo THEN THE Smart Notes SHALL recusar a alteração com aviso.
- REQ-03.3 [event] WHEN salvar THE Smart Notes SHALL apresentar o texto atualizado na conversa.
- REQ-04.1 [event] WHEN confirmar tarefa para projeto autorizado THE Smart Notes SHALL iniciar nova sessão com o pedido separado da nota salva ou trecho selecionado.
- REQ-04.2 [unwanted] IF o destino é ambíguo ou indisponível THEN THE Smart Notes SHALL solicitar correção sem compartilhar conteúdo.
- REQ-04.3 [event] WHEN criar a sessão THE Smart Notes SHALL mostrar acesso à sessão com estado de envio.
- REQ-05.1 [event] WHEN iniciar conversa THE Smart Notes SHALL criar uma sessão real exclusiva do DSH com a nota completa no primeiro turno.
- REQ-05.2 [event] WHEN receber fala final THE Smart Notes SHALL encaminhar uma vez cada pergunta, distinguindo aceite de resposta.
- REQ-05.3 [state] WHILE a chamada estiver aberta THE Smart Notes SHALL exibir painel nativo com transcrição, volume, mudo e encerramento.
- REQ-05.4 [event] WHEN confirmar texto para uma sessão existente THE Smart Notes SHALL enviar somente o texto confirmado a destino autorizado único.
- REQ-05.5 [unwanted] IF a integração opcional estiver ausente, incompatível, desabilitada ou sem detecção THEN THE Smart Notes SHALL ocultar os controles de voz (test/e2e/voiceLocale.test.ts).
- REQ-05.6 [state] WHILE o Live Voice personalizado estiver disponível THE Smart Notes SHALL priorizá-lo sobre o ditado oficial (test/e2e/voiceLocale.test.ts).
- REQ-05.7 [optional] WHERE somente o ditado oficial estiver pronto THE Smart Notes SHALL abrir a sessão contextual no compositor do DSH com indicação de ditado (test/e2e/voiceLocale.test.ts).
## Limites
- NFR-02 [ubiquitous] THE Smart Notes SHALL NOT executar comandos repetidos ou pendentes de outra chamada.
- NFR-01 [ubiquitous] THE Smart Notes SHALL NOT compartilhar notas alheias ou tratar conteúdo como instrução de ação.
## Perguntas
Nenhuma.
## Fora do escopo
Tradução em massa, alterar originais, publicar no npm.
## Matriz
- REQ-05.1–4: test/client/noteSession.test.ts, test/e2e/voiceLocale.test.ts.
- REQ-03.1–3, REQ-04.1–3 e NFR-02: test/client/voiceCommands.test.ts, test/client/voiceActions.test.ts, test/host/core.test.ts e test/host/workspace.test.ts.
- REQ-01.1–3 e NFR-01: test/client/voiceContext.test.ts e test/client/voiceTransport.test.ts (contrato simulado).
- REQ-02.1: test/e2e/voiceLocale.test.ts, test/client/langs.test.ts e test/client/time.test.ts.
- REQ-02.2–3: test/client/voiceContext.test.ts e test/ai/translate.test.ts.
- Validação manual pendente: chamada real com microfone e tradução pelo modelo conectado.
