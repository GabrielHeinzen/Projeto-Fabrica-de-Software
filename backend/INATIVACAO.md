# Inativação de empresas e usuários

## Antes do deploy

O backend verifica as colunas na inicialização e cria apenas as ausentes. Todos os cadastros existentes e novos começam ativos. A equipe deve conferir a permissão ALTER do usuário do banco no Render. Sem ela, execute no banco do Docorys antes de publicar, somente para as colunas ausentes.

```sql
SHOW COLUMNS FROM contador LIKE 'cadastro_ativo';
SHOW COLUMNS FROM empresa_cliente LIKE 'cadastro_ativo';

ALTER TABLE contador ADD COLUMN cadastro_ativo TINYINT NOT NULL DEFAULT 1;
ALTER TABLE empresa_cliente ADD COLUMN cadastro_ativo TINYINT NOT NULL DEFAULT 1;
```

Publique o backend antes de usar os botões da interface. Uma versão anterior da API ignora o campo e poderá permitir o acesso de usuários inativos em caso de reversão. Não remova as colunas.

## Uso

Em Minhas empresas e Usuários, a lista inicia nos ativos. Selecione inativos ou todos para localizar e reativar um cadastro. Apenas administradores podem mudar a situação. Ninguém pode inativar a própria conta. Para editar um cadastro inativo, reative primeiro.

- Empresa inativa fica fora do painel em todas as competências, dos novos envios e dos próximos lembretes. Vínculos, arquivos, histórico e acesso em Documentos recebidos permanecem. Ao reativar, os vínculos voltam a contar, inclusive para competências anteriores. Envios já reservados podem terminar após a mudança.
- Usuário inativo perde o acesso na próxima requisição protegida. A senha e as preferências são preservadas. Sessões e links de recuperação antigos são invalidados mesmo após a reativação. Lembretes já em trânsito podem chegar.
- Excluir é permanente. Envios ou reservas impedem excluir a empresa. Para usuários são considerados autoria, reenvio, auditoria de lixeira e registros de lembretes. Vínculos de documentos de uma empresa sem uso são removidos junto com o cadastro. Outras chaves estrangeiras podem impedir a exclusão.

## Validação

Na pasta backend use Node 24 e `node --test test/*.test.js`. Para a conferência manual, use uma empresa e duas contas de teste. Mantenha uma sessão de funcionário em outro navegador, inative pelo administrador e confira a recusa de acesso. Reative e faça novo login. Confira uma empresa com anexo antes e depois da inativação no dashboard e em Documentos recebidos.
