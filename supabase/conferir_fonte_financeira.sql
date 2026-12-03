-- SOMENTE LEITURA. Executar no SQL Editor depois de financeiro_fonte_unica.sql.
-- Sem sessao Auth no SQL Editor, usa os helpers internos como administrador do banco.
-- Nao concede acesso aos helpers para usuarios do aplicativo.
-- Ajuste as datas na CTE periodo, mantendo os mesmos filtros nas duas telas.
WITH periodo AS (
    SELECT DATE '2026-11-16' AS inicio, DATE '2026-11-30' AS fim
), relatorio AS MATERIALIZED (
    SELECT public.financeiro_relatorio_v1(inicio, fim, NULL, true) AS dados
    FROM periodo
), registros AS (
    SELECT r.*
    FROM relatorio,
         LATERAL jsonb_to_recordset(dados->'registros') AS r(
             incluido_totais boolean, total_passageiros numeric,
             gratuidade_total numeric, km_rodado numeric, valor_total numeric
         )
    WHERE r.incluido_totais
), soma AS (
    SELECT coalesce(sum(total_passageiros), 0) AS passageiros,
           coalesce(sum(gratuidade_total), 0) AS gratuidade,
           coalesce(sum(km_rodado), 0) AS km,
           coalesce(sum(valor_total), 0) AS receita
    FROM registros
)
SELECT dados->>'fonte' AS fonte,
       dados->'periodo' AS periodo,
       dados->'resumo' AS totais_compartilhados,
       to_jsonb(soma) AS soma_dos_registros_incluidos,
       dados->'conferencia' AS conferencia,
       soma.passageiros = (dados->'resumo'->>'passageiros')::numeric
       AND soma.gratuidade = (dados->'resumo'->>'gratuidade')::numeric
       AND soma.km = (dados->'resumo'->>'km')::numeric
       AND soma.receita = (dados->'resumo'->>'receita')::numeric AS totais_batem,
       coalesce((
           SELECT jsonb_agg(jsonb_build_object(
               'id', dado->>'id', 'data', dado->>'data_op',
               'linha', dado->'linhas'->>'nome', 'saida', dado->>'hora_inicio',
               'motivo', dado->>'motivo_conciliacao',
               'passageiros', dado->'total_passageiros', 'receita', dado->'valor_total'
           ))
           FROM jsonb_array_elements(dados->'registros') dado
           WHERE (dado->>'pendencia_conciliacao')::boolean
       ), '[]'::jsonb) AS pendencias_preservadas
FROM relatorio CROSS JOIN soma;
