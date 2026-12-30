# Perfis do Docorys

Há dois níveis. FUNCIONARIO acessa as empresas, edita cadastros e trabalha
com documentos. ADMIN também gerencia contas e pode excluir empresas.
Ambos usam o próprio nome no cabeçalho para abrir Meu perfil.
O servidor lê o nível atual no banco a cada requisição interna.

## Ativação antes do merge

1. Teste em uma cópia do banco e faça backup do TiDB antes da migração real.
   Confirme que DB_HOST e DB_NAME em backend/.env correspondem ao destino.
2. Consulte a conta que será a primeira administradora com
   `SELECT id_contador, Nome, email FROM contador ORDER BY Nome;`.
   Confirme o ID e o e-mail diretamente no banco. Não envie senhas nem o .env.
3. No Codespaces, com a branch deste PR e as dependências instaladas, entre
   em backend/ e rode `node scripts/ativar-perfis.cjs ID EMAIL`, substituindo
   ID e EMAIL pelos dois valores conferidos. O comando valida a conta e
   a capacidade de senha_login (73 caracteres ou mais). Se necessário,
   revise a largura da coluna preservando as restrições antes de continuar.
4. O script usa ALTER para incluir contador.perfil com padrão FUNCIONARIO
   e promove só a conta indicada. O DDL pode permanecer aplicado se houver
   falha posterior. Corrija o erro e repita se ainda não existir administrador.
   O script recusa nova promoção se já existir um administrador.
5. Confira o resultado com
   `SELECT id_contador, Nome, perfil FROM contador WHERE perfil = 'ADMIN';`.
   Publique backend e frontend juntos e recarregue o navegador.

## Verificação

Use duas contas de teste. Confira a aba Usuários e a exclusão de empresa
apenas no perfil administrativo. Verifique que um funcionário consegue
atualizar os próprios dados, que novas contas começam como funcionário
e que ambos acessam todas as empresas. Para alterar e-mail ou senha pessoal,
confirme a senha atual. Outro administrador pode mudar o nível da sua conta.
Uma conta não pode remover a si mesma nem alterar seu próprio nível.

## Senhas e retorno de versão

Senhas novas e alteradas usam scrypt. As senhas antigas continuam no formato
anterior até cada usuário alterá-las em Meu perfil. Não houve migração em massa.
Depois da primeira gravação em scrypt, voltar ao login antigo impede o uso
da senha normal dessas contas. Em caso de rollback, mantenha o verificador
compatível e as proteções de acesso. Não restaure dados antigos sobre dados
novos sem conciliação.
