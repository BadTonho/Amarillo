# Regras do agente

Estas regras valem para todo o repositório.

- Não criar o VSIX automaticamente.
- Antes de rodar `npm.cmd run package:vsix`, confirmar explicitamente com o usuário.
- Mudar a versão toda vez antes de gerar um VSIX.
- Se o VSIX for gerado sem mudar a versão, a versão antiga pode ser sobrescrita ou perdida.
- Para validar mudanças, rodar build e testes; empacotar o VSIX somente com pedido explícito depois do aumento da versão.
- Registrar em `changelogs/unreleased/CHANGELOG.md` somente alterações de código, configurações, comportamento e testes do plugin.
- Não registrar alterações de documentação ou de outras partes do projeto, salvo pedido explícito.
- Ao definir uma nova versão, usar `npm.cmd run version:set -- X.Y.Z` para arquivar as notas em `changelogs/vX.Y.Z/CHANGELOG.md`. Não editar manualmente o histórico gerado em `vscode-extension/CHANGELOG.md`.
