# Backend do Docorys

O Render continua iniciando a API com `npm start` em `backend/`.
O arquivo `index.js` carrega as variáveis de ambiente, inicia a rotina de
prazos, prepara as tabelas do Drive e abre a porta. A sincronização roda na
abertura e a cada 30 minutos. Importar `app.js` monta a aplicação sem abrir
portas, iniciar os agendamentos ou enviar e-mails.

## Onde alterar cada aba

| Aba | Arquivo em routes/ | Responsabilidade |
| --- | --- | --- |
| Login | login.js | Login e emissão do token |
| Usuários | usuarios.js | Cadastro e manutenção de contadores |
| Minhas Empresas | minhasEmpresas.js | Empresas e documentos vinculados |
| Documentos | documentos.js | Tipos de obrigação |
| Anexo de Documentos | anexoDocumentos.js | Envio e situação por competência |
| Documentos Recebidos | documentosRecebidos.js | Consulta, histórico, visualização e lixeira |
| Dashboard | dashboard.js | Indicadores, competências e armazenamento |

Cada módulo exporta um Router do Express e mantém o caminho completo da API.
A rota de disponibilidade `GET /` fica em `app.js`. Ao criar uma aba,
monte o novo Router em `app.js` e atualize o teste de rotas.

## Código compartilhado

- `config/database.js` cria um único pool MySQL para o processo.
- `middlewares/auth.js` valida o token e a conta ativa nas rotas que usam essas verificações.
- `middlewares/upload.js` recebe e valida PDF e JPEG.
- `services/anexos.js` integra os serviços de envio, substituição e sincronização.
  As abas e a rotina periódica devem compartilhar essas instâncias.
- `jobs/prazos.js` cuida das notificações por e-mail. A rotina também é
  executada ao iniciar a API. Use dados e destinatários de teste no desenvolvimento.

## Verificação

Em `backend/`, execute `node --test test/*.test.js` com Node 24.
O teste de rotas simula dependências externas e verifica caminhos,
métodos, middlewares e agendamentos. O inventário registra o comportamento
atual e pode ser atualizado quando as permissões mudarem.

Para a conferência com serviços reais, use um ambiente de teste e confira
login, cadastro, vínculos, indicadores, envio, reenvio e histórico.
Veja também [DRIVE.md](./DRIVE.md).
