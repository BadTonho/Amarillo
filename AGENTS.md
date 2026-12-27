# Regras do agente

Estas regras valem para todo o repositório.

- Não criar o VSIX automaticamente.
- Antes de rodar `npm.cmd run package:vsix`, confirmar explicitamente com o usuário.
- Mudar a versão toda vez antes de gerar um VSIX.
- Se o VSIX for gerado sem mudar a versão, a versão antiga pode ser sobrescrita ou perdida.
- Para validar mudanças, rodar build e testes; empacotar o VSIX somente com pedido explícito depois do aumento da versão.
- Registrar em `changelogs/unreleased/CHANGELOG.md` somente alterações de código, configurações, comportamento e testes do plugin.
- Separar sempre o `changelogs/unreleased/CHANGELOG.md` em exatamente três seções: `### Novas funções`, `### Melhorias` e `### Correções`.
- Não registrar alterações de documentação ou de outras partes do projeto, salvo pedido explícito.
- Ao definir uma nova versão, usar `npm.cmd run version:set -- X.Y.Z` para arquivar as notas em `changelogs/vX.Y.Z/CHANGELOG.md`. Não editar manualmente o histórico gerado em `vscode-extension/CHANGELOG.md`.

## Prevenção de regressões

- Para cada correção de bug, criar um teste que reproduza a falha e valide a correção. Registrar o sintoma, a correção, o teste e limitações conhecidas em `changelogs/unreleased/REGRESSIONS.md`.
- Nunca excluir, desativar ou enfraquecer um teste para aprovar a compilação. Justificar mudanças de limites de desempenho com medições.
- Usar exclusivamente projetos fictícios em diretórios temporários para testes de sincronização. Nunca executar testes em jogos reais.
- Preservar arquivos, configurações e projetos existentes. Para alterações no protocolo, testar versões anteriores e verificar se clientes incompatíveis ficam impedidos de sincronizar.
- Executar `npm.cmd run test:ci` antes de concluir alterações. Conferir o resultado e o relatório em `dist/reports/vX.Y.Z/TEST-REPORT.md`.
- Manter CI e release exclusivamente manuais via `workflow_dispatch`. Não adicionar empacotamento ou publicação aos comandos de teste.
