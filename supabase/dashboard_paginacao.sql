-- Executar depois de horarios_operacao.sql e gratuidade_lancamentos.sql.
-- Atualiza apenas a consulta: nao altera nem exclui lancamentos.
-- O desempate por ID garante uma ordem estavel entre paginas.
CREATE OR REPLACE FUNCTION public.listar_lancamentos_dashboard(
    p_linha_id integer,
    p_data_inicio date,
    p_data_fim date
)
RETURNS SETOF jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_setor text := public.current_user_sector();
BEGIN
    IF coalesce(v_setor, '') NOT IN ('Administração', 'Financeiro', 'Operacional', 'TI') THEN
        RAISE EXCEPTION 'Seu setor não tem acesso aos lançamentos.' USING ERRCODE = '42501';
    END IF;

    RETURN QUERY
    SELECT CASE
        WHEN v_setor = 'Operacional' THEN jsonb_build_object(
            'id', l.id,
            'data_op', l.data_op,
            'linha_id', l.linha_id,
            'escala_id', l.escala_id,
            'horario_operacao_id', l.horario_operacao_id,
            'tabela', ho.tabela,
            'ida_volta', ho.ida_volta,
            'hora_inicio', l.hora_inicio,
            'hora_fim', l.hora_fim,
            'quantidade_motorista', l.quantidade_motorista,
            'quantidade_comum', l.quantidade_comum,
            'quantidade_escolar', l.quantidade_escolar,
            'quantidade_vt', l.quantidade_vt,
            'gratuidade_total', l.gratuidade_total,
            'km_rodado', l.km_rodado,
            'linhas', CASE WHEN li.id IS NULL THEN NULL ELSE jsonb_build_object('nome', li.nome) END
        )
        ELSE to_jsonb(l) || jsonb_build_object(
            'tabela', ho.tabela,
            'ida_volta', ho.ida_volta,
            'linhas', CASE WHEN li.id IS NULL THEN NULL ELSE jsonb_build_object('nome', li.nome) END
        )
    END
    FROM public.lancamentos l
    LEFT JOIN public.linhas li ON li.id = l.linha_id
    LEFT JOIN public.horarios_operacao ho ON ho.id = l.horario_operacao_id
    WHERE (p_linha_id IS NULL OR l.linha_id = p_linha_id)
      AND (p_data_inicio IS NULL OR l.data_op >= p_data_inicio)
      AND (p_data_fim IS NULL OR l.data_op <= p_data_fim)
    ORDER BY l.data_op DESC, l.hora_inicio ASC, l.id ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.listar_lancamentos_dashboard(integer, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.listar_lancamentos_dashboard(integer, date, date) TO authenticated;

NOTIFY pgrst, 'reload schema';
