# Lembretes do Docorys

Em **Meu perfil**, cada usuário pode marcar uma, ambas ou nenhuma das opções e salvar. As duas começam desligadas. A preferência vale para o e-mail do cadastro e abrange as empresas compartilhadas do escritório. Cada pessoa recebe uma mensagem individual. Desmarcar as duas opções não afeta a recuperação de senha.

- **Resumo semanal** reúne na segunda-feira as pendências do mês atual, inclusive vencidas. Os totais consideram as obrigações ativas previstas para a competência.
- **Aviso de vencimento** inclui apenas o que vence em dois dias corridos, mesmo na virada do mês ou ano. Quando os dois tipos coincidem, o aviso entra no resumo sem repetir o documento.
- Sem pendências elegíveis não há mensagem. Uma nova ativação após o envio do dia vale para as próximas datas.

A data limite cadastrada é o primeiro vencimento. Único ocorre uma vez. Mensal, trimestral, semestral e anual avançam 1, 3, 6 e 12 meses. Dias inexistentes usam o último dia do mês. Não há ajuste por feriado. Revise datas e periodicidades antigas antes de ativar. O painel atual pode contar todos os vínculos ativos, mesmo os que não vencem no mês. A confirmação de entrega segue a consulta do painel, inclusive envios sem arquivo e lixeira confirmada na última sincronização.

## Publicação

O Render reutiliza DOCORYS_URL (HTTPS do frontend) e as credenciais GMAIL_* da recuperação. Publicar o backend antes de salvar preferências no frontend. O banco precisa permitir CREATE na primeira inicialização ou receber previamente as duas tabelas.

```sql
CREATE TABLE IF NOT EXISTS preferencias_email (
    id_contador BIGINT PRIMARY KEY, semanal TINYINT NOT NULL DEFAULT 0, prazo TINYINT NOT NULL DEFAULT 0
  );
CREATE TABLE IF NOT EXISTS lembrete_email (
    id_contador BIGINT NOT NULL, dia DATE NOT NULL, estado VARCHAR(16) NOT NULL,
    PRIMARY KEY (id_contador,dia)
  );
```

O backend verifica ao iniciar após sincronizar o Drive e de hora em hora das 8h às 23h de Brasília. Se ficar adormecido o dia inteiro, o aviso do dia não será enviado retroativamente.

## GitHub Actions opcional

No repositório, abra Settings → Secrets and variables → Actions → Variables. Crie DOCORYS_API_URL com a origem pública HTTPS do **backend** no Render, sem caminho, credenciais ou parâmetros. Sem essa variável o job é pulado. O workflow consulta a raiz da API às 11h07 e 12h07 UTC (8h07 e 9h07 em Brasília) para acordar o serviço. Horários podem atrasar. O processamento continua no Render. O sucesso da consulta HTTP só confirma que a API respondeu.

## Conferência

Em backend com Node 24, execute `node --test test/*.test.js`. A suíte usa banco em memória e envio simulado. Para validar a interface, entre em Meu perfil, marque uma opção, salve e reabra. Confirme que as escolhas de uma segunda conta continuam independentes.

A chave por conta e data evita repetição entre instâncias. ENVIADO indica confirmação da API do Gmail. RESERVADO indica execução em curso ou interrompida. INCERTO indica falha sem confirmação. Confira o Gmail antes de qualquer intervenção. Uma reserva sem confirmação bloqueia nova tentativa naquele dia para evitar duplicatas.

```sql
SELECT dia, estado, COUNT(*) AS quantidade FROM lembrete_email
GROUP BY dia, estado ORDER BY dia DESC LIMIT 30;
```
