# Recuperação de senha do Docorys

## Antes do deploy

1. Na Vercel, copie o domínio estável que aponta para Production. Confira se abre o Docorys sem pedir login da Vercel.
2. No ambiente do backend no Render, configure `DOCORYS_URL` com a origem completa, por exemplo `https://docorys.example`. Substitua pelo domínio real. Não inclua /Login nem use uma URL de preview ou o endereço da API. Para desenvolvimento local, use http://localhost:5173 se essa for a porta do Vite.
3. Mantenha GMAIL_FROM, GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET e GMAIL_REFRESH_TOKEN no backend. O frontend usa VITE_API_URL como no login.
4. A inicialização cria recuperacao_senha uma vez e exige permissão CREATE se a tabela ainda não existir. Se o usuário do Render não tiver essa permissão, execute previamente no banco selecionado o SQL abaixo. A API depende da tabela para validar sessões.

```sql
CREATE TABLE IF NOT EXISTS recuperacao_senha (
  id_contador BIGINT PRIMARY KEY,
  resumo CHAR(64) NULL UNIQUE,
  vinculo CHAR(64) NULL,
  solicitado BIGINT NOT NULL,
  versao INT NOT NULL DEFAULT 0
);
```

## Validar com uma conta de teste

- Na pasta backend, rode `node --test test/*.test.js` com Node 24. Os testes de recuperação usam SQLite em memória e Gmail simulado.
- Após publicar backend e frontend, mantenha uma sessão aberta em outro navegador. No login, preencha o e-mail cadastrado e clique em **Esqueci minha senha**. Confira a entrega e o domínio do botão. A resposta é igual para endereços cadastrados e desconhecidos.
- Abra o link e confirme a nova senha. Confira o retorno ao login, a recusa da senha antiga, o acesso com a nova e a recusa da sessão antiga na próxima requisição protegida. Reabra o link do e-mail e tente salvar novamente. O servidor deve recusar.
- O link fica na memória da página após a abertura. Se atualizar a tela, abra novamente pelo e-mail. Só o último link emitido funciona, por 15 minutos ou até o uso. A troca pelo administrador continua disponível.

## Operação

A resposta 202 confirma a solicitação. O envio ocorre em segundo plano no próprio processo, sem fila persistente. Em caso de interrupção ou falha no Gmail, confira os logs e solicite novamente. Não registre links, senhas ou tokens.

O intervalo entre emissões por conta é de 60 segundos no banco. Por processo e por janela de 15 minutos há até 3 solicitações por endereço, 30 por IP e 60 tentativas de redefinir por IP. Atrás de proxy, o IP visto pelo Express pode ser compartilhado. Os limites em memória reiniciam com o serviço. A versão de sessão precisa ser preservada mesmo quando o link expira.
