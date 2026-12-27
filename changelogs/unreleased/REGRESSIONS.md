## Conexão recusada durante a inicialização

Ao clicar em Start Bridge enquanto o serviço ainda iniciava, a extensão podia enviar uma solicitação antes de a porta aceitar conexões. A extensão agora compartilha a tentativa entre cliques e aguarda até 90 segundos pela resposta do serviço.

- `tests/regression/connection/bridge.test.ts` simula 60 segundos de espera, dez cliques e uma porta já ocupada.
- `tests/bridge-state.test.ts` cobre falha, nova tentativa e encerramento do processo.
- A causa específica da demora observada no Studio ainda não foi determinada. O teste usa um relógio simulado.
