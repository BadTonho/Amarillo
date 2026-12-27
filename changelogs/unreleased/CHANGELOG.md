### Inicialização da ponte

- A extensão aguarda até 90 segundos pela resposta do serviço local, inclusive quando o processo já existe, e verifica o projeto e a autenticação antes de solicitar a conexão ao Studio.
- Cliques simultâneos em Start Bridge compartilham a mesma tentativa. Novos testes cobrem conexão recusada durante a inicialização, encerramento do processo e nova tentativa após falha.
