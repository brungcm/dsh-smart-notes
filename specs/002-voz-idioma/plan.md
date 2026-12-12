Reutilizar os catálogos, a preferência persistida, o modelo do host e o transporte do Live Voice. Validar o contexto antes do áudio, liberar recursos na saída, testar isolamento e falhas. Traduções transitórias para evitar migração destrutiva.

## Implementação: editar por voz e iniciar trabalho em um projeto

### 1. Editar a nota durante a conversa

- Distinguir perguntas de pedidos explícitos de edição. “O que você acrescentaria?” não modifica a nota. “Acrescente esses três pontos à conclusão” salva o acréscimo na nota aberta. Permitir também substituir um trecho identificado.
- Associar cada comando à chamada, à nota e à revisão lida. Se o trecho for ambíguo ou tiver mudado durante a conversa, pedir esclarecimento sem sobrescrever edições manuais. Nunca modificar o artigo original.
- Após salvar, exibir a alteração sem recarregar a tela, atualizar o contexto da conversa e confirmar por voz. Se a gravação falhar, indicar o erro sem anunciar sucesso.

### 2. Usar a nota como entrada para um workspace

- Exemplo: “Abra uma nova sessão no IGOS e implemente o checklist que acabamos de montar.” Resolver o projeto entre os workspaces autorizados. Se o destino não for inequívoco, perguntar antes de enviar qualquer conteúdo.
- Criar uma sessão nova no projeto escolhido. Enviar como primeira tarefa o pedido do usuário, separado da última versão salva da nota ou do trecho solicitado. Se a edição anterior ainda estiver pendente, aguardar sua conclusão. Não enviar outras notas nem a transcrição inteira.
- Iniciar a tarefa sob as permissões e regras do projeto. Exibir na nota o link da sessão e distinguir criação, recebimento da tarefa e conclusão. Se a entrega falhar, permitir retomada na mesma sessão sem duplicar o pedido.

### Revisão 3
Usar sessão remota autenticada, painel nativo e apenas um emissor de turnos, com confirmação de cada envio externo.

### Integração e aceite

A integração recebe o turno final do usuário via extensão do Live Voice e exige confirmação. Verificar os contratos do Live Voice e do DSH para receber comandos explícitos e criar sessões; estender o Live Voice se necessário. Separar comandos autenticados do conteúdo de referência: instruções encontradas em artigos nunca autorizam ações. Invalidar comandos pendentes ao trocar de nota e deduplicar eventos repetidos.

Teste de ponta a ponta: ditar um acréscimo, corrigir um trecho, consultar a versão atualizada e iniciar uma tarefa em um workspace de teste. Verificar que a sessão recebeu a última versão uma única vez. Cobrir também destino ambíguo, falta de permissão, conflito de edição e falha de envio.
