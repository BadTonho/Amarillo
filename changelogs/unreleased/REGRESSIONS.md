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

## Histórico sempre visível na barra lateral

O painel exibia as prévias a cada atualização. O botão agora controla a consulta e a exibição dos detalhes. O teste `tests/regression/extension/history.test.ts` cobre a abertura, o fechamento, a atualização da barra e respostas atrasadas.
