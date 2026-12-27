### Conexao com o Roblox Studio 0.750+

Data do registro: 2026-12-23

- O host padrao do plugin passou de `127.0.0.1` para `localhost`, porque o Studio passou a recusar requisicoes de plugins para IPs de loopback.
- Configuracoes salvas ou digitadas com `127.0.0.1` ou `::1` sao convertidas para `localhost` automaticamente.
- Regenerado `src/plugin/Amarillo.lua`.

### Ajuste do default de ClickablePrompt

Data do registro: 2026-09-15

- Ajustado o default semântico de `ProximityPrompt.ClickablePrompt` para `true`, alinhando snapshots locais sem esse campo ao valor retornado pelo Studio.
- Mantidos valores explícitos locais, incluindo `ClickablePrompt = false`, como diferenças reais de sincronização.
- Adicionados testes para ausência, preservação explícita e diff da propriedade.

### Suporte a ProximityPrompt

Data do registro: 2026-09-15

- Adicionadas as propriedades serializaveis de `ProximityPrompt` aos snapshots e a inspecao pelo MCP.
- A normalizacao do hash agora trata os valores padrao do `ProximityPrompt` sem ignorar alteracoes explicitas.
- Regenerado `src/plugin/Amarillo.lua` e adicionados testes de snapshot, diff e propriedades do MCP.

### Blacklist persistente para subarvores do Studio

Data do registro: 2026-09-15

- Adicionado `syncBlacklist` ao projeto, com heranca e deduplicacao por `AmarilloId`.
- O daemon ignora subarvores blacklisted nos snapshots locais e do Studio, hashes, diffs, watchers e patches de script.
- O syncback preserva os arquivos locais blacklisted durante aplicacoes e limpeza de mounts.
- O plugin grava o atributo reservado `AmarilloSync = "Blacklist"`, acompanha movimentos e renomeacoes pelo `AmarilloId` e oferece `Blacklist Selection` e `Unblacklist Selection`.
- Adicionada rota autenticada de sessao para persistir e remover regras da blacklist.
- Adicionados testes de snapshots, hash/diff, preservacao, watcher, patches, heranca e deduplicacao.

### Detecção opcional de Models

Data do registro: 2026-09-13

- Mantido o `Workspace` desativado por padrão.
- Adicionada a configuração persistente `detectModels`, desativada por padrão.
- Adicionado o toggle `Detect Models` na página de Settings do plugin.
- O estado de detecção passou a ser enviado nos payloads de conexão e snapshot.
- Models são procurados somente dentro dos mounts ativos.
- O snapshot coleta apenas um descriptor compacto do Model: nome, identidade/caminho, classe, atributos, propriedades serializáveis e resumo dos filhos.
- O snapshot não baixa MeshParts, texturas, assets, arquivos binários, Source ou a hierarquia completa.
- A sincronização grava descriptors em `init.meta.json` com `modelDescriptor: true`.
- Descriptors atualizam somente Models já existentes; nunca criam, removem ou limpam filhos.
- Models antigos sem `modelDescriptor` continuam sendo tratados como objetos opacos.
- `search_instances`, `get_descendants` e `get_instance_info` continuam consultando Models independentemente da opção.
- Regenerado `src/plugin/Amarillo.lua`.

### Correcoes identificadas nos testes

Data do registro: 2026-09-13

- A instalacao do plugin agora verifica o hash e a versao do `Amarillo.lua` realmente copiado para a pasta de plugins do Roblox.
- O runtime empacotado passa a ter prioridade sobre um `Amarillo.lua` antigo dentro do workspace.
- A instalacao informa quando o Studio ainda esta executando uma versao antiga em memoria e orienta reiniciar o Studio.
- O plugin atualiza o cache do ScriptEditorService antes de validar o snapshot aplicado, evitando divergencias de Source causadas por texto aberto desatualizado.
- Snapshots e aplicacoes grandes cedem o processamento periodicamente para reduzir timeouts do Studio.
- Escritas e remocoes da sincronizacao local repetem erros transitorios do Windows, incluindo `EBUSY`, `EPERM`, `EACCES` e `ENOTEMPTY`.
- Regenerado `src/plugin/Amarillo.lua` e validado com a suite completa: 307 testes aprovados.

### Correcao de carregamento no Roblox Studio

Data do registro: 2026-09-13

- Corrigido o limite de registradores locais do Luau causado pela concatenacao dos modulos do plugin em um unico arquivo.
- O gerador mantem as funcoes locais nos arquivos-fonte, mas gera as funcoes de modulo sem exceder o limite de 200 registradores do Studio.
- Regenerado `src/plugin/Amarillo.lua`.
- Validado com a suite completa: 307 testes aprovados.

### Sourcemap opcional sem dependencia obrigatoria de Rojo

Data do registro: 2026-09-13

- A geracao automatica de sourcemap do Amarillo passou a ficar desativada por padrao.
- A configuracao do Luau LSP nao ativa mais `autogenerate`, evitando chamadas independentes ao Rojo.
- Configuracoes existentes com `luau-lsp.sourcemap.autogenerate` ativo passam a ser alinhadas para `false` sem executar Rojo.
- Quando a opcao e ativada, ausencia de Rojo ou Aftman e tratada como skip opcional, sem falhar a inicializacao ou a sincronizacao.
- Erros reais de projeto do Rojo continuam sendo reportados normalmente.
- Adicionados testes para ausencia de Rojo/Aftman e para erros reais de geracao.
