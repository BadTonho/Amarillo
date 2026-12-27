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

## Histórico sempre visível na barra lateral

O painel exibia as prévias a cada atualização. O botão agora controla a consulta e a exibição dos detalhes. O teste `tests/regression/extension/history.test.ts` cobre a abertura, o fechamento, a atualização da barra e respostas atrasadas.
