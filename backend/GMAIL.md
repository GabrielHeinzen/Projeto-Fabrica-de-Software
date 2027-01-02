# Envio pelo Gmail no Docorys

Esta etapa disponibiliza o serviço HTTPS e o teste manual. Nenhum alerta ou
e-mail de recuperação é disparado ao iniciar a aplicação por este módulo.
A rotina antiga de prazos ainda não chama o Gmail. Não configure SMTP para ela.

## Autorização local

1. No projeto do Google Cloud, habilite Gmail API e declare gmail.send em Acesso a dados.
   Preserve drive.file. Em Clientes, crie um cliente OAuth separado do tipo
   App para computador para o Gmail e baixe o JSON em uma pasta privada fora do repositório.
2. Baixe scripts/autorizar-gmail.cjs na mesma pasta. Com Node 22+ no próprio computador,
   execute `node autorizar-gmail.cjs "cliente-gmail.json"` substituindo pelo nome do JSON.
   Abra o endereço do terminal nesse computador em até cinco minutos.
   Confira a conta, o projeto e a permissão de envio. Em caso de bloqueio,
   revise a política de acesso do Google e da organização antes de prosseguir.
3. Guarde o token mostrado localmente e feche a aba. Nunca publique o JSON, o token,
   a URL de retorno ou capturas da autorização. Não substitua variáveis DRIVE_*.

## Variáveis do backend

- GMAIL_CLIENT_ID vem de installed.client_id do novo JSON.
- GMAIL_CLIENT_SECRET vem de installed.client_secret.
- GMAIL_REFRESH_TOKEN vem do retorno do script.
- GMAIL_FROM é o endereço da mesma conta Gmail autorizada.

Cadastre em Secrets do Codespaces, limitados ao repositório de teste, e reinicie
o Codespace. Use uma conta de teste e valores separados no Render quando publicar.
Não armazene credenciais no frontend. Não use a senha da conta Google.

## Teste

Na branch desta alteração, em backend/ com as dependências instaladas:

- `node --test test/gmail.test.js` usa respostas simuladas.
- `node scripts/testar-gmail.cjs --enviar-para-mim` envia um único e-mail real
  para GMAIL_FROM. Só execute após conferir a conta. Confira a pasta Enviados
  antes de repetir o teste caso haja timeout.

No backend, reutilize uma instância de criarGmail() para chamadas enviar({para, assunto, texto}).
O serviço admite um destinatário por mensagem e não registra conteúdo nem tokens.
A aceitação da mensagem pelo Gmail não confirma entrega na caixa de entrada.
