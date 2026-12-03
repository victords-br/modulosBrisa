-- Controle Financeiro — Indicadores gerenciais (painel interativo) ---------------------------
--
-- Cria a RPC que agrega os lançamentos do Controle Financeiro para alimentar o painel de
-- indicadores (KPIs, gráficos e comparativos). O acesso é restrito aos setores Administração e TI.
--
-- Regras de negócio respeitadas:
--   * "Passageiros" = quantidade_motorista + quantidade_comum + quantidade_escolar
--                     + quantidade_vt + gratuidade_total (o Excesso NÃO entra).
--   * "KM" = soma de km_rodado.
--   * "Receita" = soma de valor_total (valor_city + valor_garagem + valor_excesso).
--   * Um lançamento da grade substitui o antigo quando data, linha e saída identificam
--     um único trecho; correspondências ambíguas preservam o registro antigo para revisão.
--   * Lançamentos totalmente vazios (sem passageiros, sem KM e sem receita) são desconsiderados.
--
-- Execute depois de `gratuidade_lancamentos.sql`. É idempotente: pode ser reexecutado.

CREATE OR REPLACE FUNCTION public.obter_indicadores_financeiros(
    p_data_inicio date DEFAULT NULL,
    p_data_fim date DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_setor text := public.current_user_sector();
    v_inicio date := coalesce(p_data_inicio, (date_trunc('month', current_date))::date);
    v_fim date := coalesce(p_data_fim, current_date);
BEGIN
    IF coalesce(v_setor, '') NOT IN ('Administração', 'TI') THEN
        RAISE EXCEPTION 'Apenas os setores Administração e TI podem consultar os indicadores.' USING ERRCODE = '42501';
    END IF;

    IF v_fim < v_inicio THEN
        RAISE EXCEPTION 'A data final não pode ser anterior à data inicial.' USING ERRCODE = '22023';
    END IF;

    RETURN (
        WITH base AS (
            SELECT
                l.id,
                l.data_op,
                l.linha_id,
                li.nome                                AS linha_nome,
                extract(hour FROM l.hora_inicio)::int  AS hora,
                coalesce(l.quantidade_motorista, 0)    AS q_motorista,
                coalesce(l.quantidade_comum, 0)        AS q_comum,
                coalesce(l.quantidade_escolar, 0)      AS q_escolar,
                coalesce(l.quantidade_vt, 0)           AS q_vt,
                coalesce(l.gratuidade_total, 0)        AS q_gratuidade,
                coalesce(l.km_rodado, 0)               AS km,
                coalesce(l.valor_total, 0)             AS receita,
                (coalesce(l.quantidade_motorista, 0)
                 + coalesce(l.quantidade_comum, 0)
                 + coalesce(l.quantidade_escolar, 0)
                 + coalesce(l.quantidade_vt, 0)
                 + coalesce(l.gratuidade_total, 0))    AS passageiros
            FROM public.lancamentos l
            LEFT JOIN public.linhas li ON li.id = l.linha_id
            WHERE l.data_op BETWEEN v_inicio AND v_fim
              AND (
                    l.horario_operacao_id IS NOT NULL
                 OR NOT EXISTS (
                        SELECT 1
                        FROM public.lancamentos n
                        WHERE n.data_op = l.data_op
                          AND n.linha_id IS NOT DISTINCT FROM l.linha_id
                          AND n.horario_operacao_id IS NOT NULL
                          AND n.hora_inicio = l.hora_inicio
                          AND (
                              SELECT count(*)
                              FROM public.horarios_operacao ho
                              WHERE ho.linha_id = l.linha_id
                                AND ho.tipo_dia_id = public.tipo_dia_por_data(l.data_op)
                                AND ho.horario_saida = l.hora_inicio
                          ) = 1
                    )
              )
        ),
        filtrada AS (
            SELECT *
            FROM base
            WHERE NOT (passageiros = 0 AND km = 0 AND receita = 0)
        ),
        resumo AS (
            SELECT
                count(*)                       AS viagens,
                count(DISTINCT linha_id)       AS linhas,
                coalesce(sum(passageiros), 0)  AS passageiros,
                coalesce(sum(q_gratuidade), 0) AS gratuidade,
                coalesce(sum(km), 0)           AS km,
                coalesce(sum(receita), 0)      AS receita
            FROM filtrada
        ),
        por_linha AS (
            SELECT linha_id,
                   min(linha_nome)   AS linha_nome,
                   sum(passageiros)  AS passageiros,
                   sum(q_gratuidade) AS gratuidade,
                   sum(km)           AS km,
                   sum(receita)      AS receita,
                   count(*)          AS viagens
            FROM filtrada
            GROUP BY linha_id
        ),
        por_hora AS (
            SELECT hora,
                   sum(passageiros)  AS passageiros,
                   sum(q_gratuidade) AS gratuidade,
                   sum(km)           AS km,
                   sum(receita)      AS receita,
                   count(*)          AS viagens
            FROM filtrada
            GROUP BY hora
        ),
        por_linha_hora AS (
            SELECT linha_id,
                   min(linha_nome)  AS linha_nome,
                   hora,
                   sum(passageiros) AS passageiros
            FROM filtrada
            GROUP BY linha_id, hora
        )
        SELECT jsonb_build_object(
            'periodo', jsonb_build_object('inicio', v_inicio, 'fim', v_fim),
            'resumo', (
                SELECT jsonb_build_object(
                    'viagens', r.viagens,
                    'linhas', r.linhas,
                    'passageiros', r.passageiros,
                    'gratuidade', r.gratuidade,
                    'pct_gratuidade',
                        CASE WHEN r.passageiros > 0
                             THEN round(r.gratuidade::numeric * 100 / r.passageiros, 2) ELSE 0 END,
                    'km', round(r.km, 2),
                    'km_medio_viagem',
                        CASE WHEN r.viagens > 0 THEN round(r.km / r.viagens, 2) ELSE 0 END,
                    'receita', round(r.receita, 2),
                    'ticket_medio',
                        CASE WHEN r.passageiros > 0 THEN round(r.receita / r.passageiros, 2) ELSE 0 END,
                    'passageiros_por_km',
                        CASE WHEN r.km > 0 THEN round(r.passageiros / r.km, 2) ELSE 0 END,
                    'receita_por_km',
                        CASE WHEN r.km > 0 THEN round(r.receita / r.km, 2) ELSE 0 END,
                    'media_passageiros_viagem',
                        CASE WHEN r.viagens > 0 THEN round(r.passageiros::numeric / r.viagens, 1) ELSE 0 END
                )
                FROM resumo r
            ),
            'composicao', (
                SELECT jsonb_build_object(
                    'motorista', coalesce(sum(q_motorista), 0),
                    'comum', coalesce(sum(q_comum), 0),
                    'escolar', coalesce(sum(q_escolar), 0),
                    'vt', coalesce(sum(q_vt), 0),
                    'gratuidade', coalesce(sum(q_gratuidade), 0)
                )
                FROM filtrada
            ),
            'por_linha', coalesce((
                SELECT jsonb_agg(jsonb_build_object(
                        'linha_id', linha_id,
                        'linha', linha_nome,
                        'passageiros', passageiros,
                        'gratuidade', gratuidade,
                        'pct_gratuidade',
                            CASE WHEN passageiros > 0
                                 THEN round(gratuidade::numeric * 100 / passageiros, 2) ELSE 0 END,
                        'km', round(km, 2),
                        'receita', round(receita, 2),
                        'viagens', viagens,
                        'passageiros_por_km',
                            CASE WHEN km > 0 THEN round(passageiros / km, 2) ELSE 0 END,
                        'receita_por_km',
                            CASE WHEN km > 0 THEN round(receita / km, 2) ELSE 0 END,
                        'media_passageiros_viagem',
                            CASE WHEN viagens > 0 THEN round(passageiros::numeric / viagens, 1) ELSE 0 END
                    ) ORDER BY (CASE WHEN km > 0 THEN passageiros / km ELSE 0 END) DESC)
                FROM por_linha
            ), '[]'::jsonb),
            'por_hora', coalesce((
                SELECT jsonb_agg(jsonb_build_object(
                        'hora', hora,
                        'passageiros', passageiros,
                        'gratuidade', gratuidade,
                        'km', round(km, 2),
                        'receita', round(receita, 2),
                        'viagens', viagens,
                        'passageiros_por_km',
                            CASE WHEN km > 0 THEN round(passageiros / km, 2) ELSE 0 END
                    ) ORDER BY hora NULLS LAST)
                FROM por_hora
            ), '[]'::jsonb),
            'por_linha_hora', coalesce((
                SELECT jsonb_agg(jsonb_build_object(
                        'linha_id', linha_id,
                        'linha', linha_nome,
                        'hora', hora,
                        'passageiros', passageiros
                    ))
                FROM por_linha_hora
            ), '[]'::jsonb)
        )
    );
END;
$$;

REVOKE ALL ON FUNCTION public.obter_indicadores_financeiros(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.obter_indicadores_financeiros(date, date) TO authenticated;

-- Auditoria da grade: compara cada horário esperado com lançamentos da grade ou legados.
-- Horários legados só são associados automaticamente quando a saída identifica um único trecho.
CREATE OR REPLACE FUNCTION public.auditar_lancamentos_financeiros(
    p_data_inicio date,
    p_data_fim date
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_setor text := public.current_user_sector();
BEGIN
    IF coalesce(v_setor, '') NOT IN ('Administração', 'TI') THEN
        RAISE EXCEPTION 'Apenas os setores Administração e TI podem auditar os lançamentos.' USING ERRCODE = '42501';
    END IF;

    IF p_data_inicio IS NULL OR p_data_fim IS NULL OR p_data_fim < p_data_inicio THEN
        RAISE EXCEPTION 'Informe um período válido para a auditoria.' USING ERRCODE = '22023';
    END IF;

    IF p_data_fim - p_data_inicio > 366 THEN
        RAISE EXCEPTION 'A auditoria aceita períodos de até 367 dias.' USING ERRCODE = '22023';
    END IF;

    RETURN (
        WITH calendario AS (
            SELECT
                g.d::date AS data_op,
                public.tipo_dia_por_data(g.d::date) AS tipo_dia_id
            FROM generate_series(
                p_data_inicio::timestamp,
                p_data_fim::timestamp,
                interval '1 day'
            ) AS g(d)
        ),
        grade_datas AS (
            SELECT c.data_op,
                   c.tipo_dia_id,
                   count(ho.id)::integer AS horarios_grade
            FROM calendario c
            LEFT JOIN public.horarios_operacao ho
                ON ho.tipo_dia_id = c.tipo_dia_id
            GROUP BY c.data_op, c.tipo_dia_id
        ),
        esperados AS (
            SELECT
                c.data_op,
                c.tipo_dia_id,
                ho.id AS horario_operacao_id,
                ho.linha_id,
                li.nome AS linha,
                ho.tabela,
                ho.ida_volta,
                ho.horario_saida,
                ho.horario_chegada,
                count(*) OVER (
                    PARTITION BY c.data_op, ho.linha_id, ho.horario_saida
                ) AS trechos_mesma_saida
            FROM calendario c
            JOIN public.horarios_operacao ho
                ON ho.tipo_dia_id = c.tipo_dia_id
            JOIN public.linhas li ON li.id = ho.linha_id
        ),
        antigos_por_horario AS (
            SELECT
                l.data_op,
                l.linha_id,
                l.hora_inicio,
                count(*)::integer AS quantidade_registros,
                min(l.id::text)::uuid AS lancamento_id
            FROM public.lancamentos l
            WHERE l.data_op BETWEEN p_data_inicio AND p_data_fim
              AND l.horario_operacao_id IS NULL
              AND l.hora_inicio IS NOT NULL
            GROUP BY l.data_op, l.linha_id, l.hora_inicio
        ),
        valores AS (
            SELECT
                e.*,
                n.id AS id_novo,
                a.quantidade_registros AS antigos_no_horario,
                l_antigo.id AS id_antigo,
                CASE WHEN n.id IS NOT NULL
                     THEN coalesce(n.quantidade_motorista, 0)
                        + coalesce(n.quantidade_comum, 0)
                        + coalesce(n.quantidade_escolar, 0)
                        + coalesce(n.quantidade_vt, 0)
                        + coalesce(n.gratuidade_total, 0)
                     WHEN a.quantidade_registros = 1
                     THEN coalesce(l_antigo.quantidade_motorista, 0)
                        + coalesce(l_antigo.quantidade_comum, 0)
                        + coalesce(l_antigo.quantidade_escolar, 0)
                        + coalesce(l_antigo.quantidade_vt, 0)
                        + coalesce(l_antigo.gratuidade_total, 0)
                     ELSE 0
                END AS passageiros,
                CASE WHEN n.id IS NOT NULL THEN coalesce(n.km_rodado, 0)
                     WHEN a.quantidade_registros = 1 THEN coalesce(l_antigo.km_rodado, 0)
                     ELSE 0
                END AS km,
                CASE WHEN n.id IS NOT NULL THEN coalesce(n.valor_total, 0)
                     WHEN a.quantidade_registros = 1 THEN coalesce(l_antigo.valor_total, 0)
                     ELSE 0
                END AS total_financeiro
            FROM esperados e
            LEFT JOIN public.lancamentos n
                ON n.data_op = e.data_op
               AND n.linha_id = e.linha_id
               AND n.horario_operacao_id = e.horario_operacao_id
            LEFT JOIN antigos_por_horario a
                ON a.data_op = e.data_op
               AND a.linha_id = e.linha_id
               AND a.hora_inicio = e.horario_saida
            LEFT JOIN public.lancamentos l_antigo
                ON l_antigo.id = a.lancamento_id
        ),
        classificados AS (
            SELECT
                v.*,
                CASE
                    WHEN v.id_novo IS NOT NULL THEN
                        CASE WHEN v.passageiros = 0 AND v.km = 0 AND v.total_financeiro = 0
                             THEN 'LANÇADO VAZIO' ELSE 'PREENCHIDO' END
                    WHEN coalesce(v.antigos_no_horario, 0) > 1
                      OR (coalesce(v.antigos_no_horario, 0) = 1 AND v.trechos_mesma_saida > 1)
                        THEN 'REVISAR LEGADO'
                    WHEN v.id_antigo IS NOT NULL THEN
                        CASE WHEN v.passageiros = 0 AND v.km = 0 AND v.total_financeiro = 0
                             THEN 'LANÇADO VAZIO' ELSE 'PREENCHIDO' END
                    ELSE 'SEM LANÇAMENTO'
                END AS status
            FROM valores v
        ),
        modelos_mistos AS (
            SELECT
                l.data_op,
                l.linha_id,
                min(li.nome) AS linha,
                count(*) FILTER (WHERE l.horario_operacao_id IS NOT NULL)::integer AS lancamentos_grade,
                count(*) FILTER (WHERE l.horario_operacao_id IS NULL)::integer AS lancamentos_legados
            FROM public.lancamentos l
            LEFT JOIN public.linhas li ON li.id = l.linha_id
            WHERE l.data_op BETWEEN p_data_inicio AND p_data_fim
            GROUP BY l.data_op, l.linha_id
            HAVING count(*) FILTER (WHERE l.horario_operacao_id IS NOT NULL) > 0
               AND count(*) FILTER (WHERE l.horario_operacao_id IS NULL) > 0
        )
        SELECT jsonb_build_object(
            'periodo', jsonb_build_object('inicio', p_data_inicio, 'fim', p_data_fim),
            'resumo', (
                SELECT jsonb_build_object(
                    'dias_com_grade', count(DISTINCT data_op),
                    'horarios_esperados', count(*),
                    'preenchidos', count(*) FILTER (WHERE status = 'PREENCHIDO'),
                    'lancados_vazios', count(*) FILTER (WHERE status = 'LANÇADO VAZIO'),
                    'sem_lancamento', count(*) FILTER (WHERE status = 'SEM LANÇAMENTO'),
                    'revisar_legado', count(*) FILTER (WHERE status = 'REVISAR LEGADO'),
                    'dias_sem_grade', (SELECT count(*) FROM grade_datas WHERE horarios_grade = 0),
                    'grupos_modelos_mistos', (SELECT count(*) FROM modelos_mistos)
                )
                FROM classificados
            ),
            'pendencias', coalesce((
                SELECT jsonb_agg(jsonb_build_object(
                    'data', data_op,
                    'linha_id', linha_id,
                    'linha', linha,
                    'horario_operacao_id', horario_operacao_id,
                    'tabela', tabela,
                    'ida_volta', ida_volta,
                    'hora_saida', to_char(horario_saida, 'HH24:MI'),
                    'hora_chegada', to_char(horario_chegada, 'HH24:MI'),
                    'status', status,
                    'passageiros', passageiros,
                    'km', km
                ) ORDER BY data_op, linha, horario_saida, tabela)
                FROM classificados
                WHERE status <> 'PREENCHIDO'
            ), '[]'::jsonb),
            'dias_sem_grade', coalesce((
                SELECT jsonb_agg(jsonb_build_object(
                    'data', data_op,
                    'tipo_dia_id', tipo_dia_id
                ) ORDER BY data_op)
                FROM grade_datas
                WHERE horarios_grade = 0
            ), '[]'::jsonb),
            'modelos_mistos', coalesce((
                SELECT jsonb_agg(jsonb_build_object(
                    'data', data_op,
                    'linha_id', linha_id,
                    'linha', linha,
                    'lancamentos_grade', lancamentos_grade,
                    'lancamentos_legados', lancamentos_legados
                ) ORDER BY data_op, linha)
                FROM modelos_mistos
            ), '[]'::jsonb)
        )
    );
END;
$$;

REVOKE ALL ON FUNCTION public.auditar_lancamentos_financeiros(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.auditar_lancamentos_financeiros(date, date) TO authenticated;

NOTIFY pgrst, 'reload schema';
