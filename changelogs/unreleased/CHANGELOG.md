### Inicialização da ponte

- A extensão aguarda até 90 segundos pela resposta do serviço local, inclusive quando o processo já existe, e verifica o projeto e a autenticação antes de solicitar a conexão ao Studio.
- Cliques simultâneos em Start Bridge compartilham a mesma tentativa. Novos testes cobrem conexão recusada durante a inicialização, encerramento do processo e nova tentativa após falha.

### Testes do plugin

- Novos testes simulam uma inicialização de 60 segundos, porta ocupada, reconexão com alterações locais e clientes de versões anteriores.
- A sincronização é verificada com até 2.048 scripts, incluindo medições de leitura e cálculo de hash. Outros testes conferem renomeações, exclusões, blacklist e preservação de arquivos de Models.
