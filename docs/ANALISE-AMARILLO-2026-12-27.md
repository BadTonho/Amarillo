# Amarillo — revisão de confiabilidade e desempenho

27/12/2026 · commit `06ab4b5` · Windows x64 · Node 24.18.0

**Recomendação** — corrigir a persistência e o encerramento da sessão antes de distribuir uma nova versão. A interface pode indicar sincronização concluída quando o disco ainda contém o conteúdo anterior.

## Como foi feita a análise

`npm.cmd run test:ci` concluiu a compilação e as verificações com 346 testes aprovados em 24,5 s de execução dos testes. O relatório local dessa execução foi gerado em `dist/reports/v1.2.3/TEST-REPORT.md`. Os experimentos adicionais abaixo usaram o daemon compilado, diretórios temporários e eventos simulados. Eles ainda não fazem parte da suíte. O jogo do usuário e o Studio real ficaram fora dos testes.

## Falhas reproduzidas

### 1. Prioridade crítica — alteração recebida durante uma gravação se perde

Em um projeto temporário com `Hello.server.luau`, enviar `return 2` por `updateStudioSnapshot`. Iniciar `flushStudioWrite` e enviar `return 3` antes de aguardar a conclusão da primeira gravação. Depois de 420 ms, o arquivo continha `return 2`, o cache continha `return 3`, a fila estava vazia e a sincronização indicava `ready`. Reenviar a terceira versão não agendou outra gravação.

O agendamento altera o trabalho em andamento, mas a conclusão o remove sem verificar se chegou uma revisão mais recente. A confirmação manual também usa o hash atual da sessão, que pode ter mudado durante a escrita. O teste de rajadas em `tests/daemon-sync.test.ts:1470` cobre alterações anteriores ao começo da gravação.

**Correção e teste** — capturar uma revisão imutável por gravação, guardar a última revisão pendente e só confirmar o hash efetivamente persistido. Usar uma barreira no teste para entregar a terceira versão durante a escrita da segunda. Conferir arquivo, hash confirmado e fila após a conclusão.

Fontes em `src/daemon/services/studio-snapshot-writer.ts:24,82,115,149,168` e `src/daemon/app.ts:4160`.

### 2. Prioridade alta — desconectar pode descartar uma gravação

Enviar uma alteração automática e chamar `closeSession` imediatamente. Havia um trabalho pendente. Depois de 400 ms a fila estava vazia e o arquivo conservava o valor inicial. A rota HTTP confirma o recebimento antes da persistência. Ao executar, o gravador já não encontra a sessão.

**Correção e teste** — aguardar a gravação da sessão antes de removê-la, com prazo e comunicação explícita de falha. Testar o fechamento pelo endpoint, incluindo erro de disco. Diferenciar recebimento e persistência no estado mostrado ao usuário.

Fontes em `src/daemon/routes/studio.ts:189-199`, `src/daemon/routes/session.ts:27-35`, `src/daemon/app.ts:3353` e `src/daemon/services/studio-snapshot-writer.ts:96`.

### 3. Prioridade alta — o filtro de eventos ignora arquivos independentes

Após gravar um script vindo do Studio, criar `Other.server.luau` no mesmo projeto e chamar `onWorkspaceFileChanged` dentro da janela de 1,5 s. O evento não entrou no histórico e nenhum comando foi enfileirado. O arquivo local continuou existindo. A supressão também é global enquanto há qualquer gravação pendente.

**Correção e teste** — suprimir apenas o caminho e conteúdo que o daemon acabou de escrever. Reavaliar eventos concorrentes ao final da gravação. Verificar arquivos distintos, projetos distintos e uma edição humana no mesmo caminho. Manter a proteção contra ciclos Studio ↔ disco.

Fontes em `src/daemon/app.ts:158,2533-2551` e `tests/daemon-sync.test.ts:786`.

### 4. Prioridade alta — comandos podem ficar sem resposta após desconexão

Enfileirar `get_tree` com espera de resposta e prazo de 50 ms. Encerrar a sessão com uma resposta pendente. Após 180 ms a promessa não tinha sido resolvida nem rejeitada. A limpeza cancela os temporizadores e apaga as referências sem avisar quem aguarda.

**Correção e teste** — rejeitar cada operação pendente com erro de sessão encerrada antes de limpar a coleção, como já ocorre no desligamento do daemon. Repetir em reconexão e troca de janela.

Fontes em `src/daemon/app.ts:1237,2181-2204,3353,3804`.

### 5. Prioridade média — o atualizador espera seis horas após falha de rede

Simulando a rede indisponível, houve uma tentativa inicial e nenhuma nova tentativa na primeira ou na quinta hora. A segunda tentativa ocorreu na sexta hora. O comando manual continua disponível.

**Correção e teste** — separar a última consulta concluída da última tentativa. Usar intervalos progressivos para erros transitórios e respeitar os limites da API. Simular recuperação da rede e conferir que a preferência de desativar consultas automáticas é respeitada.

Fonte em `vscode-extension-src/updates.ts:142-150`.

## Inicialização e oportunidades de otimização

A indexação do histórico é síncrona e ocorre antes de abrir a porta HTTP. Medi a mesma pasta com 512 scripts locais em um projeto base e três derivados.

| Projetos examinados | Scripts únicos | Leituras de scripts | Tempo de indexação |
| --- | ---: | ---: | ---: |
| Base e três derivados | 512 | 2.048 | 1.426 ms |
| Só a base | 512 | 512 | 338 ms |
| Base e três derivados, repetição | 512 | 2.048 | 1.432 ms |

A primeira melhoria é deduplicar pastas e arquivos por caminho normalizado antes de ler o conteúdo. Depois, avaliar indexação incremental com indicação de prontidão. A medição é da indexação isolada e não determina a causa dos 57 segundos observados anteriormente no jogo.

Fontes em `src/daemon/app.ts:1134-1170,1847-1862` e `src/daemon/lib/activity-log.ts:37`.

## Riscos encontrados por leitura do código

- **Instalação do plugin do Studio** — a ativação respeita `autoInstallPlugin`, mas iniciar a ponte chama a cópia independentemente dessa opção. Arquivos diferentes são substituídos sem comparar se o destino é mais novo. Centralizar a decisão e exigir consentimento para retroceder de versão. Ver `vscode-extension-src/extension.ts:1390,2541,3710`.
- **Barra lateral** — o carregamento pode terminar depois que a visualização foi encerrada ou substituída. A atualização também reescreve o HTML inteiro. Capturar a visualização e a revisão do pedido antes dos pontos de espera. Descartar respostas antigas e preservar formulários e posição de leitura. Ver `vscode-extension-src/extension.ts:2031-2056`.
- **Histórico aberto** — ao recriar o painel, a visualização pede o histórico novamente e o provedor repete a consulta de saúde. Medir antes de otimizar e reaproveitar a resposta da mesma atualização somente se projeto e endereço continuarem os mesmos. Ver `vscode-extension-src/sidebar-render.ts:290` e `vscode-extension-src/extension.ts:2063`.

## Ordem sugerida

1. Criar testes determinísticos para as quatro falhas de sincronização e encerramento, verificando conteúdo real em disco.
2. Corrigir a fila e o encerramento, depois restringir a supressão de eventos.
3. Reduzir leituras duplicadas e medir a inicialização até a primeira resposta de saúde.
4. Ajustar o atualizador e o ciclo da barra lateral. Validar em Windows e Ubuntu pela CI manual e no Studio com um projeto descartável.
