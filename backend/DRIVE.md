# Anexos privados no Meu Drive (homologação)

Esta branch usa a API REST v3 com fetch nativo do Node 22+. Preserva a estrutura de envio_documento e utiliza tabelas auxiliares. O TiDB mantém o nome original e a referência drive:ID em envio_documento.url_arquivo. A pasta privada Sistema Contabil é criada pelo app no primeiro upload, seguida de código e razão social, ano e mês. Exemplo: `Sistema Contabil/0015 - Empresa Exemplo LTDA/2026/12/DCTF_12-2026_001.pdf`. No próximo envio, a pasta antiga `Empresa 15` é atualizada no mesmo local. Arquivos antigos não são renomeados. A sequência considera o maior sufixo correspondente presente na pasta, compartilhado por PDF e JPG, e as reservas recentes da instância. Pode haver lacunas ou números repetidos entre instâncias. Cada envio cria um arquivo com ID próprio. Não compartilhe a pasta por link.

## Configurar sem afetar a produção

1. Use uma conta Google controlada pelo escritório. Para testar, use arquivos fictícios e um serviço Render separado, ligado a esta branch com um banco de teste, JWT_SECRET próprio e sem disparos reais de e-mail. Não use uma prévia do frontend apontando para o backend de produção.
2. No [Google Cloud](https://console.cloud.google.com/), selecione um projeto e ative a [Google Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com). No Google Auth Platform configure a marca e o público. Para Gmail use Externo e inclua a conta nos usuários de teste. Em Acesso a dados, solicite apenas https://www.googleapis.com/auth/drive.file.
3. Em Clientes, crie um cliente OAuth do tipo **App para computador** para o utilitário local. Baixe o JSON **fora do repositório**. Não envie esse arquivo nem as chaves ao chat ou ao GitHub.
4. Baixe apenas backend/scripts/autorizar-drive.cjs para o computador do responsável. No terminal local, com Node 22+, execute `node autorizar-drive.cjs "caminho/cliente.json"`. Abra a URL exibida no mesmo computador. A resposta chega via 127.0.0.1, não pelo Codespaces. Autorize com a conta de teste.
5. No painel do serviço de teste no Render, em Environment, guarde DRIVE_CLIENT_ID e DRIVE_CLIENT_SECRET (campos client_id e client_secret dentro de installed no JSON) e DRIVE_REFRESH_TOKEN (valor exibido uma vez pelo utilitário local). Feche a aba e limpe a área de transferência. Nunca use variáveis VITE_ para esses dados.
6. Todos os contadores cadastrados têm acesso a todas as empresas após login. A API verifica a existência da conta em cada operação de anexos. Configure VITE_API_URL da prévia de teste com a URL do serviço de teste.
7. Rode `node --test backend/test/drive.test.js` na raiz. Envie um PDF e um JPG fictícios, confira as pastas, abra os arquivos em Recebidos, teste envio opcional sem arquivo e confirme que outro contador consegue visualizar os mesmos anexos e que requisições sem JWT são bloqueadas. Confira que uma falha na autorização não cria registro de sucesso.

## Antes de produção

- O modo Externo em teste emite refresh tokens de sete dias para o Drive. Configure a publicação adequada ao escritório e refaça a autorização. Se usarem Drive compartilhado do Workspace, adapte o destino e as permissões antes de ativar esta versão.
- Revise as contas existentes antes de habilitar dados reais. As rotas de gestão de usuários exigem login de um contador existente. Em banco vazio, provisione a primeira conta pelo processo de inicialização do banco.
- Copie e confira os anexos locais antes de qualquer redeploy do Render. O código lê referências antigas somente se o arquivo ainda existir no disco. Não há migração automática.
- Configure backup independente, controle de consumo e limites de concorrência. Multer mantém até 25 MB em memória por envio. Se o Drive confirmar o upload mas o TiDB falhar, confira a referência registrada no log antes de remover qualquer arquivo. A criação concorrente de pastas só é coordenada dentro de uma instância.
- Referências: [escopo](https://developers.google.com/workspace/drive/api/guides/api-specific-auth), [OAuth local](https://developers.google.com/identity/protocols/oauth2/native-app), [expiração](https://developers.google.com/identity/protocols/oauth2#expiration).

## Conferência automática de anexos

A API consulta os metadados do Drive ao abrir um anexo e faz uma varredura paginada na inicialização e a cada 30 minutos (minutos 00 e 30) enquanto estiver ativa. Um serviço suspenso não executa o agendamento. Atualize a página para ver os resultados. A rotina de conferência não move nem restaura arquivos.

A primeira inicialização cria a tabela auxiliar anexo_drive_estado se ausente. Confirme a permissão CREATE ou peça ao administrador para executar o SQL de schema em services/driveSync.js antes do deploy. Sem a tabela, o servidor não inicia. Não há atualização destrutiva em envio_documento. Os painéis e a tela de anexos calculam a pendência sem contar arquivos confirmados na lixeira. A rotina pré-existente de e-mails que consulta o status bruto não foi alterada.

- Na lixeira do Drive: o envio sai da contagem. Outro envio válido ou registro sem anexo mantém a obrigação cumprida.
- Indisponível: não foi possível confirmar o acesso. Uma exclusão definitiva ou perda de permissão pode retornar 404. A última situação confirmada é preservada. Falhas de OAuth, rede ou inventário incompleto não confirmam exclusão.
- Restauração: o mesmo ID precisa voltar a estar acessível. Em Documentos Recebidos, use Verificar novamente ou aguarde a varredura. Um novo upload manual diretamente no Drive cria outro ID e não é importado.

Para homologar, use dados fictícios. Envie duas versões do mesmo documento, mova uma à lixeira, confira a contagem, mova a outra e confira a pendência. Restaure uma delas pelo Drive e abra novamente no sistema. Repita com outro documento sem abrir o arquivo, aguardando o agendamento com a API ativa.

## Mover um anexo para a lixeira pelo Docorys

Em Documentos Recebidos, qualquer contador ativo autenticado pode selecionar Excluir em um anexo disponível no Drive. Confira o arquivo, a empresa e a competência. Cancelar ou pressionar Esc antes de confirmar não envia solicitação. A confirmação chama POST /documentos-recebidos/:envio/lixeira com confirmar igual a true. A API confere a referência do banco, o tipo e a empresa no Drive. Não existe operação de exclusão definitiva neste fluxo.

A tabela anexo_drive_auditoria é criada sob demanda na primeira solicitação que precisa mover um arquivo. Se faltar permissão CREATE, o administrador pode executar o schema de services/driveTrash.js. Sem registro do pedido, o Drive não é alterado. A tabela registra o ID do contador, o envio, a referência, a hora da solicitação e a confirmação. Uma linha sem confirmado_em exige conferência manual. O Docorys não atribui a um contador uma ação já feita diretamente no Drive.

O envio original fica no histórico. Ao restaurar o arquivo na lixeira do Drive, clique em Verificar novamente ou aguarde a conferência agendada. A restauração depende da disponibilidade do arquivo na lixeira. O dashboard reflete a mudança na próxima consulta.

Teste com dados fictícios: cancelar, confirmar, recarregar o painel, restaurar pelo Drive e verificar novamente. Execute node --test backend/test/*.test.js na raiz para os testes simulados.

## Recuperação de novos envios interrompidos

O backend cria envio_drive_operacao sob demanda. Se o usuário do banco não tem permissão CREATE, execute previamente o schema em services/uploadRecovery.js. Falhas na reserva impedem o upload e não desativam a leitura dos documentos anteriores. A tabela guarda o ID reservado no Drive, a chave da operação, empresa, tipo, competência, data, nome original, resumo SHA-256 e, ao concluir, o ID do envio. Não há cópia dos bytes no banco.

1. A tela atribui uma chave por arquivo selecionado. Ao repetir a mesma seleção, reaproveita a chave. Recarregar ou selecionar novamente cria outra operação. Clientes antigos sem chave recebem uma chave gerada pelo servidor por requisição.
2. A API reserva o ID do Drive e registra a intenção no banco antes de enviar o conteúdo. Repetições da mesma operação usam o mesmo ID. Um envio sem anexo continua independente do Drive.
3. A gravação do envio e do recibo usa uma transação curta com bloqueio da operação. Se a resposta se perder, a API consulta o recibo e nunca remove o arquivo para compensar.
4. Ao iniciar e a cada 30 minutos com o servidor ativo, a sincronização confere operações sem recibo, mesmo quando ainda não existe nenhum envio concluído. Só conclui arquivos acessíveis fora da lixeira com o ID reservado e os metadados correspondentes. Não importa automaticamente arquivos antigos nem itens criados manualmente no Drive.
5. Quando o conteúdo não chegou ao Drive, o servidor não tem os bytes para reenviar. Tente de novo mantendo a seleção. Se a página foi fechada, confira Documentos Recebidos e o Drive antes de criar outro envio. Pedidos sem arquivo ou com dados divergentes permanecem pendentes para revisão. Não há expurgo automático de recibos ou tentativas.

Consulta de suporte, sem dados de conteúdo:

```sql
SELECT operacao, id_cliente, id_tipo_documento, competencia, criado_em
FROM envio_drive_operacao WHERE id_envio IS NULL ORDER BY criado_em;
```

Para testes locais use Node 24 e `node --test backend/test/*.test.js`. Os testes de recuperação usam SQLite em memória como simulação, sem reproduzir o bloqueio real do TiDB. Em homologação, valide com PDF e JPEG fictícios e confira o ID do recibo após o envio.

## Reenvio de anexos

O backend precisa de permissão CREATE no primeiro início para preparar
`reenvio_drive`. Para antecipar a criação, use o SQL exportado como
`schema` em `services/replacement.js`.

O POST de documentos responde 409 com CONFIRMAR_REENVIO quando encontra
anexos do Drive fora da lixeira para a mesma empresa, tipo e competência.
Após confirmar, repita o POST com a mesma operação e o campo substituir
contendo o id_envio escolhido. Cancelar pula apenas esse item do lote.
A consulta usa o estado da última sincronização. Registros locais antigos
e lançamentos sem anexo ficam fora da seleção.

A tabela reenvio_drive registra o usuário, o envio anterior e a referência.
A coluna operacao liga ao novo recibo em envio_drive_operacao.
Somente após o commit do novo envio o serviço verifica o novo arquivo e
solicita a lixeira do anterior. Uma restauração no Drive é preservada.

Se houver aviso ou interrupção após o commit, confira os dois arquivos.
Não há repetição automática da lixeira em operações já concluídas.
Para localizar trocas que precisam de conferência, use

```sql
SELECT r.operacao, r.id_envio AS anterior, o.id_envio AS novo, r.id_contador, r.solicitado_em
FROM reenvio_drive r JOIN envio_drive_operacao o ON r.operacao = o.operacao
WHERE r.confirmado_em IS NULL AND o.id_envio IS NOT NULL;
```

## Histórico de movimentações

Publicar o backend antes do frontend. O primeiro início precisa de CREATE
para as tabelas ausentes. O SQL da nova tabela historico_documentos está em
services/history.js. As tabelas envio_drive_operacao e anexo_drive_auditoria
passam a ser preparadas na inicialização mesmo sem movimentações prévias.

GET /documentos-recebidos/:envio/historico exige JWT e contador ativo.
O servidor determina empresa, obrigação e competência pelo envio selecionado.
A consulta abrange todas as versões desse grupo, incluindo registros sem arquivo.
A interface permite apenas leitura. Visualizar e baixar não geram eventos.

- Os novos envios guardam o autor da reserva e o horário do registro no banco.
  Uma reserva pendente só aparece após a confirmação do envio.
- Envios antigos podem ter apenas o dia. Reenvios e exclusões aproveitam
  auditorias existentes. Quando não há nome salvo, a consulta usa o cadastro
  atual do responsável ou seu identificador se o cadastro foi removido.
- A troca inclui a situação da lixeira nos detalhes do reenvio.
- Para alterações detectadas no Drive, a hora representa a verificação.
  Não há identificação do operador externo. Uma exclusão seguida de restauração
  entre duas verificações pode passar despercebida. Indisponibilidade isolada
  não indica exclusão. O histórico dessas transições começa com esta versão.

Para testar, use uma empresa fictícia e uma só competência. Envie um arquivo,
substitua-o e abra o relógio nas duas linhas. Confira se a sequência é a mesma.
Mova o novo arquivo para a lixeira, restaure no Drive e use Verificar novamente.
Confirme que uma segunda verificação não cria outro evento de restauração.
