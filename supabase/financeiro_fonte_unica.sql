-- Fonte unica de LEITURA. Executar depois das migracoes financeiras existentes.
-- Nao altera tabelas, lancamentos, tarifas, auditoria nem funcoes de gravacao.
-- Mantem as RPCs anteriores para comparacao e reversao.
BEGIN;

CREATE OR REPLACE FUNCTION public.financeiro_base_v1(
    p_data_inicio date, p_data_fim date, p_linha_id integer
)
RETURNS SETOF jsonb
LANGUAGE sql STABLE
SET search_path = public, pg_temp
AS $$
    WITH registros AS MATERIALIZED (
        SELECT l.*
        FROM public.lancamentos l
        WHERE (p_data_inicio IS NULL OR l.data_op >= p_data_inicio)
          AND (p_data_fim IS NULL OR l.data_op <= p_data_fim)
          AND (p_linha_id IS NULL OR l.linha_id = p_linha_id)
    ), saidas AS (
        SELECT data_op, linha_id, hora_inicio,
               count(*) FILTER (WHERE horario_operacao_id IS NOT NULL) AS novos,
               count(*) FILTER (WHERE horario_operacao_id IS NOT NULL AND EXISTS (
                   SELECT 1 FROM public.horarios_operacao h
                   WHERE h.id = registros.horario_operacao_id
                     AND h.linha_id = registros.linha_id
                     AND h.tipo_dia_id = public.tipo_dia_por_data(registros.data_op)
                     AND h.horario_saida = registros.hora_inicio
               ) AND NOT (
                   coalesce(quantidade_motorista, 0) + coalesce(quantidade_comum, 0)
                   + coalesce(quantidade_escolar, 0) + coalesce(quantidade_vt, 0)
                   + coalesce(gratuidade_total, 0) = 0
                   AND coalesce(km_rodado, 0) = 0 AND coalesce(valor_total, 0) = 0
               )) AS novos_preenchidos,
               count(*) FILTER (WHERE horario_operacao_id IS NULL) AS antigos
        FROM registros
        GROUP BY data_op, linha_id, hora_inicio
    ), grade AS (
        SELECT linha_id, tipo_dia_id, horario_saida, count(*) AS trechos
        FROM public.horarios_operacao
        GROUP BY linha_id, tipo_dia_id, horario_saida
    ), classificados AS (
        SELECT l.*,
               coalesce(l.quantidade_motorista, 0) + coalesce(l.quantidade_comum, 0)
                   + coalesce(l.quantidade_escolar, 0) + coalesce(l.quantidade_vt, 0)
                   + coalesce(l.gratuidade_total, 0) AS passageiros_calculados,
               -- So omitir quando ha uma correspondencia univoca nos dois modelos.
               (l.horario_operacao_id IS NULL AND l.hora_inicio IS NOT NULL
                AND s.novos = 1 AND s.novos_preenchidos = 1
                AND s.antigos = 1 AND coalesce(g.trechos, 0) = 1) AS substituido,
               (l.horario_operacao_id IS NULL AND
                (s.novos > 0 OR s.antigos > 1 OR coalesce(g.trechos, 0) > 1
                 OR l.hora_inicio IS NULL)) AS requer_conferencia
        FROM registros l
        JOIN saidas s ON s.data_op = l.data_op
          AND s.linha_id IS NOT DISTINCT FROM l.linha_id
          AND s.hora_inicio IS NOT DISTINCT FROM l.hora_inicio
        LEFT JOIN grade g ON g.linha_id = l.linha_id
          AND g.tipo_dia_id = public.tipo_dia_por_data(l.data_op)
          AND g.horario_saida = l.hora_inicio
    )
    SELECT (to_jsonb(c) - 'passageiros_calculados' - 'substituido' - 'requer_conferencia')
        || jsonb_build_object(
            'linhas', CASE WHEN li.id IS NULL THEN NULL ELSE jsonb_build_object('nome', li.nome) END,
            'tabela', ho.tabela, 'ida_volta', ho.ida_volta,
            'total_passageiros', c.passageiros_calculados,
            'situacao_viagem', CASE
                WHEN c.km_rodado > 0 AND c.passageiros_calculados = 0 THEN 'improdutiva'
                WHEN c.km_rodado > 0 THEN 'realizada'
                WHEN to_jsonb(c)->>'situacao_viagem' = 'nao_realizada'
                    AND nullif(btrim(to_jsonb(c)->>'justificativa_nao_realizada'), '') IS NOT NULL
                    THEN 'nao_realizada'
                ELSE 'km_nao_informado' END,
            'incluido_totais', NOT c.substituido,
            'pendencia_conciliacao', c.requer_conferencia AND NOT c.substituido,
            'motivo_conciliacao', CASE
                WHEN c.horario_operacao_id IS NOT NULL THEN 'grade'
                WHEN c.substituido THEN 'substituido_pela_grade'
                WHEN c.requer_conferencia THEN 'legado_pendente'
                ELSE 'legado_sem_substituto' END,
            'tem_informacao', NOT (c.passageiros_calculados = 0
                AND coalesce(c.km_rodado, 0) = 0 AND coalesce(c.valor_total, 0) = 0)
                OR (coalesce(to_jsonb(c)->>'situacao_viagem', '') = 'nao_realizada'
                    AND nullif(btrim(to_jsonb(c)->>'justificativa_nao_realizada'), '') IS NOT NULL),
            'receita_por_km', CASE WHEN c.km_rodado > 0
                THEN c.valor_total / c.km_rodado ELSE 0 END
        )
    FROM classificados c
    LEFT JOIN public.linhas li ON li.id = c.linha_id
    LEFT JOIN public.horarios_operacao ho ON ho.id = c.horario_operacao_id
    ORDER BY c.data_op DESC, c.hora_inicio ASC, c.id ASC;
$$;

-- Relatorio interno: lista, cards e graficos calculados no mesmo snapshot SQL.
CREATE OR REPLACE FUNCTION public.financeiro_relatorio_v1(
    p_data_inicio date, p_data_fim date, p_linha_id integer,
    p_incluir_registros boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE sql STABLE
SET search_path = public, pg_temp
AS $$
    WITH fonte AS MATERIALIZED (
        SELECT j AS dado FROM public.financeiro_base_v1(p_data_inicio, p_data_fim, p_linha_id) j
    ), base AS MATERIALIZED (
        SELECT dado,
               (dado->>'linha_id')::integer AS linha_id,
               dado->'linhas'->>'nome' AS linha_nome,
               (dado->>'data_op')::date AS data_op,
               extract(hour FROM (dado->>'hora_inicio')::time)::integer AS hora,
               (dado->>'tem_informacao')::boolean AS tem_informacao,
               dado->>'situacao_viagem' AS situacao_viagem,
               (dado->>'total_passageiros')::numeric AS passageiros,
               coalesce((dado->>'quantidade_motorista')::numeric, 0) AS q_motorista,
               coalesce((dado->>'quantidade_comum')::numeric, 0) AS q_comum,
               coalesce((dado->>'quantidade_escolar')::numeric, 0) AS q_escolar,
               coalesce((dado->>'quantidade_vt')::numeric, 0) AS q_vt,
               coalesce((dado->>'gratuidade_total')::numeric, 0) AS gratuidade,
               coalesce((dado->>'km_rodado')::numeric, 0) AS km,
               coalesce((dado->>'valor_total')::numeric, 0) AS receita
        FROM fonte WHERE (dado->>'incluido_totais')::boolean
    ), preenchidos AS (
        SELECT * FROM base WHERE tem_informacao
    ), resumo AS (
        SELECT count(*) FILTER (WHERE km > 0) AS viagens, count(DISTINCT linha_id) AS linhas,
               count(*) FILTER (WHERE situacao_viagem = 'improdutiva') AS improdutivas,
               coalesce(sum(km) FILTER (WHERE situacao_viagem = 'improdutiva'), 0) AS km_improdutivo,
               count(*) FILTER (WHERE situacao_viagem = 'nao_realizada') AS nao_realizadas,
               (SELECT count(*) FROM base WHERE situacao_viagem = 'km_nao_informado') AS km_pendente,
               coalesce(sum(passageiros) FILTER (WHERE km > 0), 0) AS passageiros_realizados,
               coalesce(sum(passageiros), 0) AS passageiros,
               coalesce(sum(gratuidade), 0) AS gratuidade,
               coalesce(sum(km), 0) AS km, coalesce(sum(receita), 0) AS receita
        FROM preenchidos
    ), por_linha AS (
        SELECT linha_id, min(linha_nome) AS linha, count(*) FILTER (WHERE km > 0) AS viagens,
               coalesce(sum(passageiros) FILTER (WHERE km > 0), 0) AS passageiros_realizados,
               sum(passageiros) AS passageiros, sum(gratuidade) AS gratuidade,
               sum(km) AS km, sum(receita) AS receita
        FROM preenchidos GROUP BY linha_id
    ), por_hora AS (
        SELECT hora, count(*) FILTER (WHERE km > 0) AS viagens, sum(passageiros) AS passageiros,
               sum(gratuidade) AS gratuidade, sum(km) AS km, sum(receita) AS receita
        FROM preenchidos GROUP BY hora
    ), por_linha_hora AS (
        SELECT linha_id, min(linha_nome) AS linha, hora, sum(passageiros) AS passageiros
        FROM preenchidos GROUP BY linha_id, hora
    ), por_data_linha AS (
        SELECT data_op, linha_id, count(*) AS registros,
               count(*) FILTER (WHERE km > 0) AS viagens,
               sum(q_motorista) AS quantidade_motorista,
               sum(gratuidade) AS gratuidade_total, sum(passageiros) AS total_passageiros,
               sum(km) AS km_rodado, sum(receita) AS valor_total,
               CASE WHEN sum(km) > 0 THEN sum(receita) / sum(km) ELSE 0 END AS receita_por_km,
               sum(coalesce((dado->>'valor_garagem')::numeric, 0)) AS valor_garagem,
               sum(coalesce((dado->>'valor_excesso')::numeric, 0)) AS valor_excesso,
               sum(coalesce((dado->>'comum')::numeric, 0)) AS comum,
               sum(coalesce((dado->>'escolar')::numeric, 0)) AS escolar,
               sum(coalesce((dado->>'vt')::numeric, 0)) AS vt
        FROM base GROUP BY data_op, linha_id
    )
    SELECT jsonb_build_object(
        'fonte', 'financeiro_v1',
        'consulta_em', statement_timestamp(),
        'periodo', jsonb_build_object('inicio', p_data_inicio, 'fim', p_data_fim),
        'resumo', (SELECT to_jsonb(r) || jsonb_build_object(
            'pct_gratuidade', CASE WHEN r.passageiros > 0 THEN round(r.gratuidade * 100 / r.passageiros, 2) ELSE 0 END,
            'km_medio_viagem', CASE WHEN r.viagens > 0 THEN round(r.km / r.viagens, 2) ELSE 0 END,
            'ticket_medio', CASE WHEN r.passageiros > 0 THEN round(r.receita / r.passageiros, 2) ELSE 0 END,
            'passageiros_por_km', CASE WHEN r.km > 0 THEN round(r.passageiros / r.km, 2) ELSE 0 END,
            'receita_por_km', CASE WHEN r.km > 0 THEN round(r.receita / r.km, 2) ELSE 0 END,
            'media_passageiros_viagem', CASE WHEN r.viagens > 0 THEN round(r.passageiros_realizados / r.viagens, 1) ELSE 0 END
        ) FROM resumo r),
        'composicao', (SELECT jsonb_build_object(
            'motorista', coalesce(sum(q_motorista), 0), 'comum', coalesce(sum(q_comum), 0),
            'escolar', coalesce(sum(q_escolar), 0), 'vt', coalesce(sum(q_vt), 0),
            'gratuidade', coalesce(sum(gratuidade), 0)) FROM preenchidos),
        'por_linha', coalesce((SELECT jsonb_agg(to_jsonb(l) || jsonb_build_object(
            'pct_gratuidade', CASE WHEN l.passageiros > 0 THEN round(l.gratuidade * 100 / l.passageiros, 2) ELSE 0 END,
            'passageiros_por_km', CASE WHEN l.km > 0 THEN round(l.passageiros / l.km, 2) ELSE 0 END,
            'receita_por_km', CASE WHEN l.km > 0 THEN round(l.receita / l.km, 2) ELSE 0 END,
            'media_passageiros_viagem', CASE WHEN l.viagens > 0 THEN round(l.passageiros_realizados / l.viagens, 1) ELSE 0 END
        ) ORDER BY l.linha_id) FROM por_linha l), '[]'::jsonb),
        'por_hora', coalesce((SELECT jsonb_agg(to_jsonb(h) || jsonb_build_object(
            'passageiros_por_km', CASE WHEN h.km > 0 THEN round(h.passageiros / h.km, 2) ELSE 0 END
        ) ORDER BY h.hora NULLS LAST) FROM por_hora h), '[]'::jsonb),
        'por_linha_hora', coalesce((SELECT jsonb_agg(to_jsonb(lh) ORDER BY lh.linha_id, lh.hora) FROM por_linha_hora lh), '[]'::jsonb),
        'por_data_linha', coalesce((SELECT jsonb_agg(to_jsonb(dl) ORDER BY dl.data_op DESC, dl.linha_id) FROM por_data_linha dl), '[]'::jsonb),
        'registros', CASE WHEN p_incluir_registros THEN coalesce((
            SELECT jsonb_agg(dado ORDER BY dado->>'data_op' DESC, dado->>'hora_inicio', dado->>'id') FROM fonte
        ), '[]'::jsonb) ELSE '[]'::jsonb END,
        'conferencia', jsonb_build_object(
            'registros', (SELECT count(*) FROM fonte),
            'incluidos', (SELECT count(*) FROM base),
            'substituidos', (SELECT count(*) FROM fonte WHERE NOT (dado->>'incluido_totais')::boolean),
            'pendentes', (SELECT count(*) FROM fonte WHERE (dado->>'pendencia_conciliacao')::boolean),
            'vazios', (SELECT count(*) FROM base WHERE NOT tem_informacao),
            'totais_consistentes', (SELECT
                r.passageiros = coalesce((SELECT sum(total_passageiros) FROM por_data_linha), 0)
                AND r.gratuidade = coalesce((SELECT sum(gratuidade_total) FROM por_data_linha), 0)
                AND r.receita = coalesce((SELECT sum(valor_total) FROM por_data_linha), 0)
                AND r.km = coalesce((SELECT sum(km_rodado) FROM por_data_linha), 0)
                FROM resumo r)
        )
    );
$$;

-- Lista branca para o Operacional: nenhum valor monetario sai do banco.
CREATE OR REPLACE FUNCTION public.financeiro_registro_operacional_v1(p_registro jsonb)
RETURNS jsonb LANGUAGE sql IMMUTABLE
SET search_path = public, pg_temp
AS $$
    SELECT coalesce(jsonb_object_agg(key, value), '{}'::jsonb)
    FROM jsonb_each(p_registro)
    WHERE key = ANY (ARRAY[
        'id', 'data_op', 'linha_id', 'escala_id', 'horario_operacao_id', 'linhas',
        'tabela', 'ida_volta', 'hora_inicio', 'hora_fim', 'quantidade_motorista',
        'quantidade_comum', 'quantidade_escolar', 'quantidade_vt', 'gratuidade_total',
        'total_passageiros', 'km_rodado', 'incluido_totais', 'pendencia_conciliacao',
        'motivo_conciliacao', 'tem_informacao', 'registros', 'viagens',
        'situacao_viagem', 'justificativa_nao_realizada'
    ]);
$$;

CREATE OR REPLACE FUNCTION public.consultar_lancamentos_consolidados(
    p_linha_id integer, p_data_inicio date, p_data_fim date
)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_setor text := public.current_user_sector();
    v_resultado jsonb;
BEGIN
    IF coalesce(v_setor, '') NOT IN ('Administração', 'Financeiro', 'Operacional', 'TI') THEN
        RAISE EXCEPTION 'Seu setor não tem acesso aos lançamentos.' USING ERRCODE = '42501';
    END IF;
    IF p_data_inicio > p_data_fim THEN
        RAISE EXCEPTION 'A data inicial não pode ser posterior à data final.' USING ERRCODE = '22023';
    END IF;
    v_resultado := public.financeiro_relatorio_v1(p_data_inicio, p_data_fim, p_linha_id, true)
        - 'por_linha' - 'por_hora' - 'por_linha_hora' - 'composicao';
    v_resultado := v_resultado || jsonb_build_object('tem_anteriores', EXISTS (
        SELECT 1 FROM public.lancamentos l
        WHERE l.data_op < p_data_inicio AND (p_linha_id IS NULL OR l.linha_id = p_linha_id)
    ));
    IF v_setor = 'Operacional' THEN
        v_resultado := jsonb_set(v_resultado, '{resumo}', (
            SELECT jsonb_object_agg(key, value)
            FROM jsonb_each(v_resultado->'resumo')
            WHERE key = ANY (ARRAY['viagens', 'linhas', 'passageiros', 'gratuidade', 'km',
                'pct_gratuidade', 'km_medio_viagem', 'passageiros_por_km', 'media_passageiros_viagem',
                'improdutivas', 'km_improdutivo', 'nao_realizadas', 'km_pendente', 'passageiros_realizados'])
        ));
        v_resultado := jsonb_set(v_resultado, '{registros}', (
            SELECT coalesce(jsonb_agg(public.financeiro_registro_operacional_v1(value) ORDER BY ord), '[]'::jsonb)
            FROM jsonb_array_elements(v_resultado->'registros') WITH ORDINALITY AS a(value, ord)
        ));
        v_resultado := jsonb_set(v_resultado, '{por_data_linha}', (
            SELECT coalesce(jsonb_agg(public.financeiro_registro_operacional_v1(value) ORDER BY ord), '[]'::jsonb)
            FROM jsonb_array_elements(v_resultado->'por_data_linha') WITH ORDINALITY AS a(value, ord)
        ));
    END IF;
    RETURN v_resultado;
END;
$$;

CREATE OR REPLACE FUNCTION public.obter_indicadores_consolidados(
    p_data_inicio date DEFAULT NULL, p_data_fim date DEFAULT NULL
)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $
DECLARE
    v_inicio date := coalesce(p_data_inicio, date_trunc('month', current_date)::date);
    v_fim date := coalesce(p_data_fim, current_date);
BEGIN
    IF coalesce(public.current_user_sector(), '') NOT IN ('Administração', 'TI') THEN
        RAISE EXCEPTION 'Apenas os setores Administração e TI podem consultar os indicadores.' USING ERRCODE = '42501';
    END IF;
    IF v_inicio > v_fim THEN
        RAISE EXCEPTION 'A data inicial não pode ser posterior à data inicial.' USING ERRCODE = '22023';
    END IF;
    RETURN public.financeiro_relatorio_v1(v_inicio, v_fim, NULL, false) - 'registros' - 'por_data_linha';
END;
$;

CREATE OR REPLACE FUNCTION public.obter_indicadores_consolidados_por_linha(
    p_data_inicio date, p_data_fim date, p_linha_id integer
)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $
BEGIN
    IF coalesce(public.current_user_sector(), '') NOT IN ('Administração', 'TI') THEN
        RAISE EXCEPTION 'Apenas os setores Administração e TI podem consultar os indicadores.' USING ERRCODE = '42501';
    END IF;
    IF p_data_inicio IS NULL OR p_data_fim IS NULL OR p_data_inicio > p_data_fim THEN
        RAISE EXCEPTION 'Informe um período válido para os indicadores.' USING ERRCODE = '22023';
    END IF;
    RETURN public.financeiro_relatorio_v1(p_data_inicio, p_data_fim, p_linha_id, false)
        - 'registros' - 'por_data_linha';
END;
$;

REVOKE ALL ON FUNCTION public.financeiro_base_v1(date, date, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.financeiro_relatorio_v1(date, date, integer, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.financeiro_registro_operacional_v1(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.consultar_lancamentos_consolidados(integer, date, date) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.obter_indicadores_consolidados(date, date) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.obter_indicadores_consolidados_por_linha(date, date, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.consultar_lancamentos_consolidados(integer, date, date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.obter_indicadores_consolidados(date, date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.obter_indicadores_consolidados_por_linha(date, date, integer) TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
