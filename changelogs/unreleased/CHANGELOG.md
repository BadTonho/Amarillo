### Novas funções

- **Atualização da extensão pelo GitHub:** a extensão consulta as releases públicas a cada seis horas enquanto está ativa e baixa uma versão estável mais recente, conferindo tamanho, SHA-256, publicador, nome e versão do pacote. A instalação pede confirmação por padrão e as preferências são do usuário (não podem ser alteradas por um projeto).
- **Comando `Amarillo: Check for Updates`:** permite verificar atualizações sob demanda, ler as novidades, instalar ou adiar, mantendo o recarregamento da janela sempre opcional.
- **Histórico de sincronização sob demanda:** o painel da barra lateral começa com o histórico recolhido e oferece **Show history** e **Hide history** para consultar as dez últimas alterações somente quando o histórico está aberto.

### Melhorias

- **Indexação inicial do histórico:** `refreshActivityKnownFiles` agora deduplica pastas de mount (incluindo diretórios aninhados) e caminhos normalizados antes de ler o disco, evitando leituras repetidas em workspaces com projeto base e derivados.
- **Inicialização da ponte:** a extensão aguarda até 90 segundos pela resposta do serviço local (inclusive quando o processo já existe), verifica projeto e autenticação antes de solicitar a conexão ao Studio e compartilha a mesma tentativa entre cliques simultâneos em Start Bridge.
- **Interface do Roblox Studio:** os botões de conexão, sincronização, ferramentas avançadas e confirmação agora acompanham a largura do painel, as páginas têm rolagem vertical para manter os controles acessíveis em janelas baixas e os seletores de serviços e pastas do Place Setup atualizam o próprio botão após o clique.
- **Barra lateral e histórico aberto:** o painel preserva a posição de rolagem e os formulários de Place Sync em andamento entre atualizações, e reaproveita o resultado de saúde da mesma atualização ao recarregar o histórico aberto quando workspace, host e porta continuam os mesmos.
- **Cobertura de testes:** novos testes cobrem inicialização de 60 segundos, porta ocupada, reconexão com alterações locais, clientes de versões anteriores e sincronização com até 2.048 scripts (com medições de leitura e cálculo de hash), além de renomeações, exclusões, blacklist e preservação de arquivos de Models.

### Correções

- **Demora para conectar o Studio em projetos grandes.** A ponte reaproveita a lista de pastas encontrada na descoberta dos projetos e abre a porta antes de ler os conteúdos para o histórico. A leitura continua em lotes e dá prioridade a alterações recentes. O painel mostra **Bridge starting** enquanto aguarda a primeira resposta.
- **Avisos repetidos de conexão no Studio.** O botão **Connect** compartilha uma tentativa entre cliques e repete falhas transitórias de conexão por até 90 segundos. O plugin só consulta ofertas depois de uma resposta bem-sucedida de `/health`.
- **Perda de alterações durante gravação em disco:** a fila de gravação de snapshots do Studio agora captura uma revisão imutável por escrita, preserva revisões recebidas durante uma gravação em andamento, confirma apenas o hash efetivamente persistido em disco e volta a agendar reenvios após erro transitório de escrita.
- **Descarte de gravações ao desconectar:** encerrar uma sessão (`/session/close`) agora aguarda o término da gravação pendente em disco antes de remover a sessão, com limite de tempo e resposta explícita de erro em caso de falha ou timeout. O estado da sessão e a resposta de `/studio/snapshot` passam a diferenciar recebimento e persistência.
- **Comandos sem resposta após desconexão:** encerramento de sessão, reconexão e troca de janela do Studio agora rejeitam imediatamente promessas de comandos pendentes (`pendingResponses`) em vez de deixá-las presas indefinidamente.
- **Filtro global de eventos do watcher:** a supressão de eventos após gravações vindas do Studio agora é restrita ao caminho e conteúdo efetivamente escritos pelo daemon, com reavaliação de eventos concorrentes ao término da escrita, evitando descartar arquivos independentes, outros projetos ou edições humanas no mesmo arquivo.
- **Espera de seis horas após falha de rede no atualizador:** falhas transitórias nas consultas automáticas agora usam backoff progressivo (5 min a 2 h) separado da última consulta concluída, respeitando `Retry-After`/`X-RateLimit-Reset` da API do GitHub e a preferência `amarillo.updates.enabled`.
- **Instalação automática e downgrade do plugin do Studio:** a opção `amarillo.autoInstallPlugin` agora é verificada de forma centralizada na ativação e ao iniciar a ponte (`Start Bridge`), e versões mais recentes de `Amarillo.lua` não são mais sobrescritas silenciosamente, exigindo confirmação explícita no comando manual.
- **Ciclo de vida da barra lateral:** atualizações assíncronas agora validam a visualização e a revisão do pedido antes de gravar no webview, descartando respostas obsoletas ou concluídas após o encerramento ou substituição do painel.
