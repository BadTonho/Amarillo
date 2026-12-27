### Confiabilidade da sincronização

- A fila de gravação de snapshots do Studio agora captura uma revisão imutável por escrita, preserva revisões recebidas durante uma gravação em andamento e confirma apenas o hash efetivamente persistido em disco.
- Encerrar uma sessão (`/session/close`) agora aguarda o término da gravação pendente em disco antes de remover a sessão, com limite de tempo e resposta explícita de erro em caso de falha ou timeout. O estado da sessão e a resposta de `/studio/snapshot` agora diferenciam recebimento e persistência.
- Encerramento de sessão, reconexão e troca de janela do Studio agora rejeitam imediatamente promessas de comandos pendentes (`pendingResponses`) em vez de deixá-las presas sem resposta.
- A supressão de eventos do watcher após gravações vindas do Studio agora é restrita ao caminho e conteúdo efetivamente escritos pelo daemon, com reavaliação de eventos concorrentes ao término da gravação, evitando descartar arquivos independentes, outros projetos ou edições humanas no mesmo arquivo.
- A indexação inicial de arquivos do histórico (`refreshActivityKnownFiles`) agora deduplica pastas de mount e caminhos normalizados antes de ler o disco, evitando leituras repetidas em workspaces com projeto base e derivados.

### Inicialização da ponte

- A extensão aguarda até 90 segundos pela resposta do serviço local, inclusive quando o processo já existe, e verifica o projeto e a autenticação antes de solicitar a conexão ao Studio.
- Cliques simultâneos em Start Bridge compartilham a mesma tentativa. Novos testes cobrem conexão recusada durante a inicialização, encerramento do processo e nova tentativa após falha.

### Testes do plugin

- Novos testes simulam uma inicialização de 60 segundos, porta ocupada, reconexão com alterações locais e clientes de versões anteriores.
- A sincronização é verificada com até 2.048 scripts, incluindo medições de leitura e cálculo de hash. Outros testes conferem renomeações, exclusões, blacklist e preservação de arquivos de Models.

### Interface do Roblox Studio

- Os botões de conexão, sincronização, ferramentas avançadas e confirmação agora acompanham a largura do painel. As páginas têm rolagem vertical para manter os controles acessíveis em janelas baixas.
- Os seletores de serviços e pastas do Place Setup atualizam o próprio botão após o clique.

### Atualização da extensão pelo GitHub

- A extensão consulta as releases públicas a cada seis horas enquanto está ativa e baixa uma versão estável mais recente. A instalação pede confirmação por padrão.
- O comando `Amarillo: Check for Updates` permite verificar agora, ler as novidades, instalar ou adiar. O recarregamento da janela é sempre opcional.
- O atualizador confere o tamanho, o SHA-256, o publicador, o nome e a versão do pacote. As preferências de atualização são do usuário e não podem ser alteradas por um projeto.
- Falhas transitórias de rede nas consultas automáticas agora usam backoff progressivo (5 min a 2 h) em vez de aguardar seis horas, respeitando `Retry-After`/`X-RateLimit-Reset` da API do GitHub e a preferência `amarillo.updates.enabled`.

### Instalação do plugin do Roblox Studio

- A opção `amarillo.autoInstallPlugin` agora é verificada de forma centralizada tanto na ativação quanto ao iniciar a ponte (`Start Bridge`).
- Versões mais recentes de `Amarillo.lua` já instaladas no Studio não são mais sobrescritas silenciosamente; retroceder de versão exige confirmação explícita no comando manual de instalação.

### Histórico de sincronização e barra lateral

- O painel começa com o histórico recolhido. Use **Show history** para consultar as dez últimas alterações e **Hide history** para ocultá-las. A barra lateral só solicita os detalhes quando o histórico está aberto.
- A barra lateral agora valida a visualização e a revisão do pedido antes de aplicar atualizações assíncronas, descartando respostas antigas ou após encerramento do painel, preservando a posição de rolagem e os formulários em andamento durante atualizações, e reaproveitando o resultado de saúde da mesma atualização ao recarregar o histórico aberto para o mesmo workspace e endereço.
