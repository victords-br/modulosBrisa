# Administração de usuários de TI

## Escalas por código, viagens e folgas

1. Execute `escalas_operacionais.sql` no SQL Editor depois de `role_permissions.sql`. O script cria os cadastros de escala operacional e regra de folga, adiciona o vínculo opcional das viagens existentes, registra substituições e protege o titular e a vigência no banco.
2. Execute `escalas_substituto_fixo.sql` depois de `escalas_operacionais.sql`. O script adiciona o substituto padrão da escala e aplica a regra de folga às viagens.
3. Execute `escalas_folgas_automaticas.sql` depois de `escalas_substituto_fixo.sql`. A migração adiciona o local-base, impede vigências sobrepostas para o mesmo titular, valida a disponibilidade do substituto durante todo o dia e cria a consulta que agrupa folgas por data e local.
4. Execute novamente `driver_access.sql` depois das migrações anteriores. “Minha escala” passa a exibir as viagens atribuídas ao motorista e as folgas previstas para o titular no período consultado.
5. Na tela TI, configure regras de ciclo usando `T` para trabalho e `F` para folga (por exemplo, `TTTTTF` para 5x1 e `TTTTTTF` para 6x1). O ciclo se repete a partir do início de vigência da escala; é possível cadastrar um padrão de até 56 dias e exceções por data na tela Escala.
6. Na tela Escala, crie cada código (por exemplo `0022.01`), selecione o titular, o substituto fixo, a regra e o local-base das folgas. Um motorista titular não pode estar em códigos com vigências sobrepostas; períodos sem sobreposição são permitidos. Se o substituto estiver alocado em outra escala no mesmo dia, a cobertura fica **Escala em branco**. O painel da data reúne automaticamente os titulares de folga por local-base; isso é um aviso de folga/cobertura, não cria uma viagem com linha, carro e horário.
7. Vincule viagens pelo seletor **Escala operacional**. Em uma folga, a viagem usa o substituto disponível; se não houver cobertura, fica marcada como **Escala em branco**. Uma substituição por data pode preencher a vaga com outro motorista disponível. Viagens antigas permanecem preservadas e aparecem como **Sem código** até serem editadas e vinculadas manualmente.
8. O painel de folgas aparece na tela Escala quando uma data é selecionada e também na impressão/PDF. “Minha escala” exibe cada folga do titular com a data, o código e o local-base. Viagens em branco não são atribuídas a nenhum motorista.

Um padrão 6x1 que simplesmente se repete a cada sete dias mantém a folga no mesmo dia da semana. A alternância entre sábados e domingos precisa de um ciclo personalizado, com todas as folgas e dias trabalhados definidos no período; revise o padrão com a operação antes de aplicá-lo. A configuração não substitui a validação das regras trabalhistas aplicáveis.

## Acesso do motorista à própria escala

1. Execute `driver_access.sql` no SQL Editor depois de `escalas_folgas_automaticas.sql`. O script cria o setor `Motorista`, adiciona o vínculo de funcionário ao perfil e atualiza a RPC restrita `minhas_escalas_motorista` para retornar viagens atribuídas e folgas do titular.
2. Publique a versão atualizada da função de administração, usada pela tela TI para associar a conta a um funcionário:

```bash
supabase functions deploy manage-users
```

3. Na tela TI, edite ou cadastre a conta, selecione o setor `Motorista` e associe o funcionário correspondente. A conta sem esse vínculo recebe uma mensagem de configuração e não vê escalas.
4. O motorista entra pela tela de login e é enviado direto a `motorista.html`; essa página consulta exclusivamente as escalas do funcionário associado ao perfil.

O motorista não recebe acesso ao portal nem aos módulos Financeiro, Escala de administração, Usuários ou Auditoria.

## Implantar auditoria

1. Execute `audit.sql` no SQL Editor do Supabase. Ela cria a tabela append-only `audit_logs`, libera a leitura somente para TI e adiciona gatilhos para lançamentos e escalas. Se a auditoria já estava instalada antes de `escalas_operacionais.sql`, execute `audit.sql` novamente para incluir os novos cadastros.
2. Publique a versão atualizada da função para registrar criação, edição e exclusão de usuários:

```bash
supabase functions deploy manage-users
```

3. Acesse **Auditoria** pela navegação do módulo TI. O histórico começa a ser gravado após a instalação; alterações anteriores não são retroativas.

Senhas e tokens não são armazenados nos eventos. A tabela de auditoria não permite edição ou exclusão pelo cliente.

## Ativar o primeiro usuário TI

1. Execute `role_permissions.sql` no SQL Editor do Supabase. O script cria o setor `TI` e aplica as permissões dos módulos.
2. Escolha um usuário Auth existente como responsável inicial de TI e execute, substituindo o e-mail:

```sql
UPDATE public.perfis
SET setor_id = (SELECT id FROM public.setores WHERE nome = 'TI')
WHERE id = (
    SELECT id
    FROM auth.users
    WHERE email = 'EMAIL_DO_PROFISSIONAL_TI'
);
```

Confirme que exatamente um perfil foi atualizado. Não compartilhe nem coloque a service-role key no navegador.

## Publicar a função segura

Na pasta do projeto, vincule o CLI Supabase ao projeto e publique a Edge Function:

```bash
supabase login
supabase link --project-ref tbhpyhzbegahcxwfjjev
supabase functions deploy manage-users
```

A função exige `SUPABASE_SERVICE_ROLE_KEY` no ambiente Edge Functions do projeto. O segredo não deve ser salvo neste repositório. O endpoint valida o JWT do chamador e permite operações somente quando o perfil pertence ao setor `TI`.

## Fonte financeira única: implantação sem alterar o histórico

Esta mudança é **aditiva e somente de leitura**. Não atualiza nem exclui lançamentos, não recalcula colunas armazenadas, não muda tarifas, tabelas, triggers de auditoria ou funções de cadastro/edição. A correção histórica de Búzios **não** está incluída.

1. Antes de ativar, mantenha o backup habitual do banco e registre os totais atuais do período a conferir. Não reexecute migrações antigas de conversão de dinheiro em passageiros.
2. Com as migrações financeiras existentes já instaladas (`horarios_operacao.sql`, `gratuidade_lancamentos.sql`, `indicadores_financeiros.sql` e `dashboard_paginacao.sql`), execute **somente** `financeiro_fonte_unica.sql`. Ele cria cinco funções novas em uma transação. As RPCs anteriores continuam intactas.
3. Execute `conferir_fonte_financeira.sql` (somente leitura) no SQL Editor. `totais_batem` e `totais_consistentes` devem ser `true`. Confira também as pendências, não apenas a igualdade dos números.
4. Publique/atualize `assets/js/dashboard.js`, `assets/js/indicadores.js` e `indicadores.html`. Recarregue ambas as telas e compare a mesma data inicial/final, todas as linhas e a identificação **Fonte única: financeiro_v1**. Antes da instalação da nova RPC, as telas continuam funcionando com as regras anteriores, mas exibem aviso explícito de possível divergência. Falhas de permissão, comunicação ou consistência não acionam essa compatibilidade.
5. Para desativar, use **somente se necessário** `reverter_fonte_financeira.sql` e recarregue as páginas. Isso remove apenas as funções novas, sem `CASCADE`, e devolve as telas às consultas anteriores com aviso. Não reexecute migrações de gravação para fazer a reversão.

As RPCs `consultar_lancamentos_consolidados` e `obter_indicadores_consolidados` usam os mesmos helpers internos (`financeiro_base_v1` e `financeiro_relatorio_v1`). Esses helpers não são executáveis por `anon` ou `authenticated`. O Operacional recebe uma lista branca de campos, sem valores financeiros; Financeiro pode consultar lançamentos, mas os Indicadores seguem exclusivos de Administração e TI.

A regra única só substitui um antigo nos totais quando existem **um antigo, um novo com informação e um único trecho da grade** para data, linha e saída. Correspondências ambíguas e lançamentos antigos diante de uma grade vazia são preservados, sinalizados como pendências e continuam nos totais provisórios. Registros substituídos não são apagados: seus IDs podem ser conferidos na própria lista. Registros totalmente zerados permanecem visíveis, mas não contam como viagens com informação. Igualdade de totais não certifica a exatidão dos valores históricos nem a realização das viagens.

Na fonte única, cada resposta JSON contém registros e totais calculados no mesmo snapshot do banco; por ser uma resposta agregada, não depende do limite de linhas da API. O carregamento continua em blocos de 10 dias: ao ampliar o período, a consulta sincroniza novamente todo o intervalo já solicitado para não misturar totais novos com dados antigos em cache. Períodos muito extensos podem demorar mais; em caso de falha, a consulta anterior é preservada e o novo bloco não é apresentado como completo. Atualizações no banco entre duas consultas podem exigir recarregar ambas as telas.

Validação local realizada em PostgreSQL isolado (PGlite), com dados sintéticos: instalação/reexecução e reversão sem mudança no hash dos registros; correspondência única, ambígua, sem linha/horário, grade vazia, filtros, período vazio, soma decimal e 1.217 registros; igualdade entre as RPCs; negação aos helpers e Indicadores para setores sem acesso; payload do Operacional sem campos monetários. A conferência dos dados reais ainda deve ser feita após instalar a migração no Supabase.

## Funcionalidades

- Para a consulta anterior à fonte única, execute `dashboard_paginacao.sql` depois de `horarios_operacao.sql` e `gratuidade_lancamentos.sql`. O script atualiza somente a RPC de leitura, com desempate por ID para paginação estável; não altera os registros. Sem filtro de datas, o dashboard começa pelos últimos 10 dias corridos (incluindo hoje); "Carregar mais dias" acrescenta os 10 dias anteriores. Com filtro de data, carrega todo o intervalo solicitado; "Limpar" retorna aos últimos 10 dias. Na compatibilidade anterior, busca todas as páginas antes de agrupar e calcular totais, descarta respostas de filtros anteriores e não apresenta totais parciais em caso de erro. `conferir_lancamentos_dia.sql` reproduz essa regra **antiga** de prioridade por data e linha. Após a fonte única, use `conferir_fonte_financeira.sql`.
- Para ativar lançamentos detalhados por viagem, execute `lancamentos_por_viagem.sql` no SQL Editor depois de `role_permissions.sql`. O script cria os campos de vínculo com a escala e quantidades de passageiros, habilita a consulta de escalas pelo Financeiro e instala as funções protegidas de tarifas e gravação.
- Cada registro de `escalas_trabalho` representa uma viagem, com sua própria linha, data e horário; `escala_operacional_id` agrupa viagens em um código sem fixar a escala a uma linha. Motorista (valor da garagem), Excesso e KM são informados por viagem; Comum, Escolar e VT são quantidades multiplicadas pelas tarifas configuradas em TI. O SIT (soma de Comum + Escolar + VT) é calculado no banco e fica disponível apenas para consultas de backend; Pagantes foi retirado da tela e do total.
- Para ativar o SIT calculado e o novo Total (SIT + Motorista + Excesso), execute `financeiro_sit.sql` no SQL Editor depois de `lancamentos_por_viagem.sql`. A migração passa a gravar o SIT (Comum + Escolar + VT) na coluna `valor_city` — que permanece no banco, disponível apenas para consultas de backend — e recalcula as linhas já existentes. A coluna `valor_total` continua sendo gerada por `valor_city + Motorista + Excesso`, sem alteração de estrutura.
- "Todos os Lançamentos" exibe três cartões no topo: **Total de Gratuidade**, **Total de Passageiros** e o **Valor Total da Receita** (este último visível apenas para **Administração**, **Financeiro** e **TI**; o módulo **Indicadores Gerenciais** segue restrito a **Administração** e **TI**). O setor **Operacional** passa a ver somente passageiros, gratuidade, viagens e KM — sem valores em R$ e sem cadastro/edição (somente leitura). Para aplicar a consulta atualizada do Operacional, reexecute `horarios_operacao.sql` no SQL Editor (o script é idempotente e pode ser reexecutado).
- Para o indicador R$ / km em "Todos os Lançamentos", execute `financeiro_km.sql` no SQL Editor depois de `lancamentos_por_viagem.sql`. A coluna mostra o Total dividido pelo KM, em verde quando o R$ / km é igual ou maior que a tarifa de VT e em vermelho quando fica abaixo. O script libera, somente para Administração, Financeiro e TI, a leitura da tarifa de VT configurada em TI.
- Para corrigir a coluna "Motorista" (que estava recebendo a quantidade de passageiros) e o Total, execute `financeiro_motorista_pagantes.sql` no SQL Editor depois de `financeiro_sit.sql`. A migração cria o campo de quantidade `Motorista (qtd.)`, migra os dados já lançados e passa a gravar em `valor_garagem` o valor em R$ (`Pagantes (R$)` = quantidade × tarifa Pagantes). O Total continua sendo a coluna gerada `valor_city + valor_garagem + valor_excesso`, sem alterar a estrutura nem as views. Rode o script uma única vez.
- Para usar a grade operacional como origem dos horários e do KM, execute `horarios_operacao.sql` no SQL Editor depois de `financeiro_motorista_pagantes.sql`. O script cria `tipos_dia` (Úteis/Sábado/Domingo) e `horarios_operacao` (trechos por linha, tipo de dia, bloco do veículo, IDA/VOLTA, horário de saída/chegada, locais e KM), adiciona `lancamentos.horario_operacao_id` e muda a gravação por viagem para vincular o lançamento ao trecho da grade. Depois, importe os trechos de `horarios_operacao_dados.csv` na tabela `horarios_operacao` (Table Editor → Import data from CSV, sem a coluna `id`). A grade atual cobre apenas os dias Úteis (tipo 1).
- Para o painel **Indicadores Gerenciais** e a auditoria da grade, execute `gratuidade_lancamentos.sql` e, em seguida, a versão atualizada de `indicadores_financeiros.sql` no SQL Editor depois de `horarios_operacao.sql`. A migração de gratuidade cria `gratuidade_total` e a coluna gerada `total_passageiros` (Motorista + Comum + Escolar + VT + Gratuidade, sem o Excesso). O script de indicadores cria as RPCs `obter_indicadores_financeiros` e `auditar_lancamentos_financeiros`, ambas restritas aos setores **Administração** e **TI**. A auditoria compara os horários previstos com lançamentos da grade e do modelo antigo, distingue falta de lançamento, lançamento vazio, horário legado ambíguo e dias sem grade. No botão **Abrir para corrigir**, o Financeiro recebe data e linha preenchidas e salva somente os trechos alterados. Se `indicadores_financeiros.sql` já foi executado anteriormente, rode a versão atualizada novamente para instalar a auditoria e atualizar a regra de prioridade do modelo novo por horário de saída.
- As tarifas iniciais são Comum R$ 4,50, Escolar R$ 2,25, Pagantes R$ 4,80 e VT R$ 4,50. TI pode alterá-las na própria tela de administração. O cálculo ocorre no banco e cada valor final fica salvo no lançamento.
- listar usuários Auth com nome, setor, status de confirmação e data de criação
- criar usuários com setor e opção de confirmar o e-mail imediatamente
- alterar nome, e-mail, setor, senha e confirmação de e-mail
- excluir usuários, exceto a própria conta e o último usuário do setor TI
