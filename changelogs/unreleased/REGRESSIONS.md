## Porta indisponível durante a indexação inicial

Em projetos grandes, a extensão exibia a ponte como offline e o Studio recebia `ConnectFail` enquanto o serviço lia arquivos e calculava hashes do histórico. Cada reinício repetia esse trabalho. A descoberta de projetos agora fornece também a listagem de pastas para o histórico. A ponte identifica os caminhos existentes antes de abrir a porta e lê os conteúdos em lotes após começar a escutar. Eventos do watcher e gravações do Studio retiram os caminhos afetados da fila. O descarte de texto acima de 8 MiB retoma a leitura na posição anterior. O painel distingue inicialização de indisponibilidade.

- `tests/regression/connection/bridge.test.ts` verifica a abertura da porta antes de calcular os hashes, uma única leitura da pasta, alterações e exclusões antes da indexação, `/health`, criação de oferta e cancelamento ao encerrar. `tests/regression/synchronization/activity-indexing.test.ts` verifica o descarte de texto e a renovação do índice. `tests/extension-routes.test.ts` verifica a indicação de inicialização no código gerado.
- Em uma medição local com 4.001 arquivos fictícios, a abertura da porta passou de 3.628 ms para 231 ms. A descoberta dos projetos ainda depende do disco. Uma edição ou exclusão anterior à primeira leitura pode ficar sem texto anterior para comparação ou reversão.

## Tentativas repetidas enquanto a ponte inicia

O Studio consultava `/studio/poll` mesmo quando `fetchDaemonHealth` devolvia falha, pois verificava apenas se a chamada protegida por `pcall` terminou sem exceção. Cada clique em **Connect** também gerava um novo aviso para a mesma indisponibilidade. O plugin agora verifica os dois resultados, compartilha a tentativa manual, repete apenas `ConnectFail` por até 90 segundos e cancela a espera ao desconectar ou trocar de projeto ou endereço.

- `tests/plugin-version.test.ts` verifica essas condições no código Luau gerado. O teste não executa o cliente HTTP do Studio. Uma chamada HTTP em curso pode terminar depois do prazo.

## Conexão recusada durante a inicialização

Ao clicar em Start Bridge enquanto o serviço ainda iniciava, a extensão podia enviar uma solicitação antes de a porta aceitar conexões. A extensão agora compartilha a tentativa entre cliques e aguarda até 90 segundos pela resposta do serviço.

- `tests/regression/connection/bridge.test.ts` simula 60 segundos de espera, dez cliques e uma porta já ocupada.
- `tests/bridge-state.test.ts` cobre falha, nova tentativa e encerramento do processo.
- A causa específica da demora observada no Studio ainda não foi determinada. O teste usa um relógio simulado.

## Controles fora do painel do Studio

Posições fixas cortavam Settings, Advanced e Send to PC em painéis estreitos. As ações agora usam colunas proporcionais, os botões de navegação acompanham a borda direita e as páginas permitem rolagem vertical.

- `tests/regression/plugin/layout.test.ts` verifica as medidas das colunas e os limites de rolagem para larguras de 360 a 768 pixels. A renderização de fontes e os cliques ainda precisam de validação visual no Studio.

## Alteração do Studio perdida durante gravação em disco

Quando um novo snapshot chegava enquanto uma gravação anterior ainda estava em andamento, `StudioSnapshotWriter.schedule()` sobrescrevia o trabalho ativo e o bloco `finally` de `flush()` removia a entrada da fila sem gravar a revisão mais recente. A confirmação manual também marcava o `lastStudioHash` atual da sessão em vez do hash efetivamente escrito. O gravador agora captura uma revisão imutável por gravação, guarda a última revisão pendente em `nextRevision` para execução sequencial imediata e só confirma o hash persistido em disco.

- `tests/regression/synchronization/snapshot-writer.test.ts` usa barreiras determinísticas para entregar uma terceira revisão durante a gravação da segunda, conferindo o conteúdo em disco, o hash confirmado e a nova tentativa após erro transitório de gravação.
- Limitação conhecida: usa o gravador assíncrono em diretório temporário com barreira injetada; cenários de travamento de arquivo pelo sistema operacional ou antivírus continuam dependendo da repetição pelo cliente.

## Desconexão descartava gravações pendentes e deixava comandos sem resposta

Ao chamar `/session/close` logo após receber um snapshot automático do Studio, a sessão era removida antes do fim do debounce de gravação e o gravador descartava o trabalho com `no_session`. No mesmo fluxo (e em reconexões ou troca de janela), `clearSessionRuntimeState()` cancelava os temporizadores de `pendingResponses` e limpava a coleção sem rejeitar as promessas pendentes. `closeSession()` agora rejeita imediatamente comandos pendentes, drena a gravação da sessão com prazo antes de remover a sessão e devolve erro explícito (`500`/`504`) em caso de falha de disco ou timeout; `clearSessionRuntimeState()` rejeita todas as operações pendentes em encerramento, reconexão e troca de janela.

- `tests/regression/synchronization/session-lifecycle.test.ts` cobre fechamento via `/session/close` com escrita pendente, erro de disco, timeout de flush, diferenciação entre recebimento e persistência e rejeição de `get_tree` em fechamento, troca de janela e reconexão.
- Limitação conhecida: se o processo do Studio encerrar abruptamente sem chamar `/session/close`, a persistência continua dependendo da conclusão normal do debounce no daemon.

## Filtro de eventos do watcher ignorava arquivos independentes após gravação do Studio

O tratamento de eventos em `onWorkspaceFileChanged()` descartava globalmente qualquer evento local enquanto houvesse qualquer gravação pendente ou durante 1,5 s após `lastDiskWriteTime`, perdendo criações e edições em arquivos distintos, outros projetos ou edições humanas no mesmo arquivo. A supressão agora registra caminho e hash SHA-1 (ou exclusão) de cada arquivo gravado pelo daemon em `recentDaemonDiskWrites`, adia apenas eventos concorrentes pertencentes a projetos com gravação em curso e os reavalia ao término da escrita.

- `tests/regression/synchronization/event-suppression.test.ts` e `tests/daemon-sync.test.ts` validam supressão de eco no caminho/conteúdo escrito, criação de arquivo independente na janela de 1,5 s, edição humana no mesmo caminho, eventos em projetos distintos durante escrita ativa, reavaliação pós-escrita e recriação após exclusão.
- Limitação conhecida: se uma edição humana gravar conteúdo idêntico ao último escrito pelo Studio dentro da janela de 1,5 s, o evento continua tratado como eco (comportamento intencional para evitar ciclos Studio ↔ disco).

## Leituras duplicadas na indexação inicial do histórico

`refreshActivityKnownFiles()` percorria todos os projetos e mounts sem deduplicar caminhos, relendo e recalculando hash dos mesmos arquivos compartilhados para cada projeto derivado antes de abrir a porta HTTP. A indexação agora deduplica raízes de mount (incluindo diretórios aninhados) e caminhos normalizados antes de ler o conteúdo em disco, registrando também a duração em `activity_index.refresh.duration`.

- `tests/regression/synchronization/activity-indexing.test.ts` monta um projeto base e três derivados compartilhando 64 scripts e comprova exatamente 1 leitura por arquivo único.
- Limitação conhecida: a indexação continua síncrona durante `refreshWorkspace()`; a migração para indexação incremental assíncrona pode ser avaliada caso workspaces muito grandes ainda apresentem latência relevante.

## Atualizador aguardava seis horas após falha transitória de rede

`registerUpdates()` gravava `amarillo.lastUpdateCheck` antes do download da lista de releases, fazendo com que uma falha de rede na inicialização bloqueasse novas consultas automáticas por seis horas. A gravação da última consulta concluída agora ocorre somente após sucesso, enquanto falhas transitórias usam um estado separado (`amarillo.updateRetry`) com backoff progressivo (5, 15, 30, 60 e 120 minutos), respeito a `Retry-After`/`X-RateLimit-Reset` e verificação contínua de `amarillo.updates.enabled`.

- `tests/regression/extension/updates.test.ts` simula queda de rede com recuperação, respostas `429` com `Retry-After` e desativação de consultas automáticas durante tentativas pendentes.
- Limitação conhecida: os testes usam relógio e `fetch` simulados; políticas de proxy corporativo continuam dependendo do ambiente de rede do VS Code.

## Instalação automática do plugin ignorava autoInstallPlugin ao iniciar a ponte e permitia downgrade silencioso

`runBridgeStart()` chamava `silentPluginInstall()` sem verificar `amarillo.autoInstallPlugin`, e `copyBundledRobloxPlugin()` sobrescrevia qualquer `Amarillo.lua` diferente sem comparar versões. A decisão foi centralizada em `vscode-extension-src/plugin-install.ts` e `silentPluginInstall()`, respeitando `autoInstallPlugin` em todos os fluxos automáticos e exigindo confirmação explícita antes de retroceder uma versão mais nova já instalada.

- `tests/regression/extension/plugin-install.test.ts` valida desativação por `autoInstallPlugin`, atualização de versão antiga, bloqueio automático de downgrade e confirmação explícita no comando manual.
- Limitação conhecida: a comparação de versões depende da declaração `local PLUGIN_VERSION = "X.Y.Z"` no arquivo `Amarillo.lua`.

## Ciclo de vida da barra lateral e recarga redundante do histórico

`AmarilloSidebarProvider.refresh()` escrevia em `this.view.webview.html` após pontos `await` sem verificar se a visualização ainda era a mesma ou já havia sido encerrada, podendo lançar erro ao fechar o painel e sobrescrever atualizações mais novas. Além disso, recriar o HTML perdia posição de rolagem e campos em preenchimento no formulário de Place Sync, e o recarregamento automático do histórico aberto repetia `/health`. O controle foi isolado em `SidebarLifecycleController` com revisão monotônica por refresh, guarda após cada `await`, persistência de rolagem/rascunho no estado do webview e reaproveitamento do `/health` da mesma atualização somente quando workspace, host e porta continuam iguais.

- `tests/regression/extension/sidebar-lifecycle.test.ts` e `tests/regression/extension/history.test.ts` validam descarte após dispose/substituição, rejeição de respostas obsoletas, preservação de rolagem e formulário e reaproveitamento condicional de `/health`.
- Limitação conhecida: os testes de script do webview executam em contexto `vm` simulado; comportamentos visuais de rolagem nativa do Electron continuam dependendo de validação manual no VS Code.

## Histórico sempre visível na barra lateral

O painel exibia as prévias a cada atualização. O botão agora controla a consulta e a exibição dos detalhes. O teste `tests/regression/extension/history.test.ts` cobre a abertura, o fechamento, a atualização da barra e respostas atrasadas.
