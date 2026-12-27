# Histórico do Amarillo

Registre mudanças do plugin em [unreleased/CHANGELOG.md](unreleased/CHANGELOG.md). Use tópicos em Markdown e, se necessário, títulos de nível 3. O build adiciona o número da versão ao histórico consolidado.

1. Quando a próxima versão estiver definida, execute `npm.cmd run version:set -- X.Y.Z` na raiz, substituindo `X.Y.Z` pelo novo número.
2. O comando arquiva as notas em `vX.Y.Z/CHANGELOG.md` e esvazia o arquivo de pendências. Ele recusa notas vazias e preserva arquivos existentes.
3. Confira as notas, execute `npm.cmd test` e inclua a pasta da versão e o arquivo de pendências no commit da atualização.
4. Depois que a atualização chegar à main, publique pelo workflow manual **Publicar release do Amarillo**. O GitHub usa as notas da versão escolhida.

O build da extensão reúne as versões em `vscode-extension/CHANGELOG.md` para o VSIX e o MCP. Alterações pendentes ficam fora desse arquivo.
