# Anexos privados no Meu Drive (homologação)

Esta branch usa a API REST v3 com fetch nativo do Node 22+. Não exige pacote novo nem alteração na tabela. O TiDB mantém o nome original e a referência drive:ID em envio_documento.url_arquivo. A pasta privada Sistema Contabil é criada pelo app no primeiro upload, seguida do ID da empresa, ano e mês. Não compartilhe a pasta por link.

## Configurar sem afetar a produção

1. Use uma conta Google controlada pelo escritório. Para testar, use arquivos fictícios e um serviço Render separado, ligado a esta branch com um banco de teste, JWT_SECRET próprio e sem disparos reais de e-mail. Não use uma prévia do frontend apontando para o backend de produção.
2. No [Google Cloud](https://console.cloud.google.com/), selecione um projeto e ative a [Google Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com). No Google Auth Platform configure a marca e o público. Para Gmail use Externo e inclua a conta nos usuários de teste. Em Acesso a dados, solicite apenas https://www.googleapis.com/auth/drive.file.
3. Em Clientes, crie um cliente OAuth do tipo **App para computador** para o utilitário local. Baixe o JSON **fora do repositório**. Não envie esse arquivo nem as chaves ao chat ou ao GitHub.
4. Baixe apenas backend/scripts/autorizar-drive.cjs para o computador do responsável. No terminal local, com Node 22+, execute `node autorizar-drive.cjs "caminho/cliente.json"`. Abra a URL exibida no mesmo computador. A resposta chega via 127.0.0.1, não pelo Codespaces. Autorize com a conta de teste.
5. No painel do serviço de teste no Render, em Environment, guarde DRIVE_CLIENT_ID e DRIVE_CLIENT_SECRET (campos client_id e client_secret dentro de installed no JSON) e DRIVE_REFRESH_TOKEN (valor exibido uma vez pelo utilitário local). Feche a aba e limpe a área de transferência. Nunca use variáveis VITE_ para esses dados.
6. Configure ANEXOS_ACESSO como JSON numa linha. Exemplo fictício `{"3":[12,15],"8":[15]}` autoriza o id_contador 3 para as empresas 12 e 15 e o 8 apenas para a 15. Sem permissão explícita a API bloqueia envio e consulta, inclusive registro sem arquivo. Configure VITE_API_URL da prévia de teste com a URL do serviço de teste.
7. Rode `node --test backend/test/drive.test.js` na raiz. Envie um PDF e um JPG fictícios, confira as pastas, abra os arquivos em Recebidos, teste envio opcional sem arquivo e confirme que outra conta sem acesso é bloqueada. Confira que uma falha na autorização não cria registro de sucesso.

## Antes de produção

- O modo Externo em teste emite refresh tokens de sete dias para o Drive. Configure a publicação adequada ao escritório e refaça a autorização. Se usarem Drive compartilhado do Workspace, adapte o destino e as permissões antes de ativar esta versão.
- Revise cadastro, alteração de senha e permissões dos contadores. A lista de acesso é provisória. O JWT só protege os arquivos se a gestão das contas também estiver protegida.
- Copie e confira os anexos locais antes de qualquer redeploy do Render. O código lê referências antigas somente se o arquivo ainda existir no disco. Não há migração automática.
- Configure backup independente, controle de consumo e limites de concorrência. Multer mantém até 25 MB em memória por envio. Se o Drive confirmar o upload mas o TiDB falhar, confira a referência registrada no log antes de remover qualquer arquivo. A criação concorrente de pastas só é coordenada dentro de uma instância.
- Referências: [escopo](https://developers.google.com/workspace/drive/api/guides/api-specific-auth), [OAuth local](https://developers.google.com/identity/protocols/oauth2/native-app), [expiração](https://developers.google.com/identity/protocols/oauth2#expiration).
