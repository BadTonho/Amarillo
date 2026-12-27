## Conexão recusada durante a inicialização

Ao clicar em Start Bridge enquanto o serviço ainda iniciava, a extensão podia enviar uma solicitação antes de a porta aceitar conexões. A extensão agora compartilha a tentativa entre cliques e aguarda até 90 segundos pela resposta do serviço.

- `tests/regression/connection/bridge.test.ts` simula 60 segundos de espera, dez cliques e uma porta já ocupada.
- `tests/bridge-state.test.ts` cobre falha, nova tentativa e encerramento do processo.
- A causa específica da demora observada no Studio ainda não foi determinada. O teste usa um relógio simulado.

## Controles fora do painel do Studio

Posições fixas cortavam Settings, Advanced e Send to PC em painéis estreitos. As ações agora usam colunas proporcionais, os botões de navegação acompanham a borda direita e as páginas permitem rolagem vertical.

- `tests/regression/plugin/layout.test.ts` verifica as medidas das colunas e os limites de rolagem para larguras de 360 a 768 pixels. A renderização de fontes e os cliques ainda precisam de validação visual no Studio.

## Histórico sempre visível na barra lateral

O painel exibia as prévias a cada atualização. O botão agora controla a consulta e a exibição dos detalhes. O teste `tests/regression/extension/history.test.ts` cobre a abertura, o fechamento, a atualização da barra e respostas atrasadas.
