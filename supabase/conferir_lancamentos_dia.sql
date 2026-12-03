-- Consulta somente leitura. Troque a data para conferir outro dia.
-- Reproduz a regra ANTERIOR do dashboard: prioridade por data e linha.
-- Apos ativar financeiro_fonte_unica.sql, use conferir_fonte_financeira.sql.
WITH registros AS (
    SELECT l.*, li.nome AS linha_nome,
           bool_or(l.horario_operacao_id IS NOT NULL)
               OVER (PARTITION BY l.data_op, l.linha_id) AS tem_grade
    FROM public.lancamentos l
    LEFT JOIN public.linhas li ON li.id = l.linha_id
    WHERE l.data_op = DATE '2026-11-16'
), classificados AS (
    SELECT *,
           horario_operacao_id IS NOT NULL OR NOT tem_grade AS considerado,
           CASE WHEN horario_operacao_id IS NOT NULL THEN 'Grade' ELSE 'Antigo' END AS origem
    FROM registros
)
SELECT data_op, linha_id, linha_nome, origem,
       CASE WHEN considerado THEN 'Incluido nos totais' ELSE 'Omitido dos totais' END AS situacao,
       count(*) AS registros,
       sum(coalesce(quantidade_motorista, 0) + coalesce(quantidade_comum, 0)
           + coalesce(quantidade_escolar, 0) + coalesce(quantidade_vt, 0)
           + coalesce(gratuidade_total, 0)) AS passageiros,
       sum(coalesce(gratuidade_total, 0)) AS gratuidades,
       sum(coalesce(valor_garagem, 0)) AS motorista_reais,
       sum(coalesce(valor_excesso, 0)) AS excesso_reais,
       sum(coalesce(comum, 0)) AS comum_reais,
       sum(coalesce(escolar, 0)) AS escolar_reais,
       sum(coalesce(vt, 0)) AS vt_reais,
       sum(coalesce(valor_total, 0)) AS receita,
       sum(coalesce(km_rodado, 0)) AS km
FROM classificados
GROUP BY data_op, linha_id, linha_nome, origem, considerado
ORDER BY linha_nome, considerado DESC, origem;
