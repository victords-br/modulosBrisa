-- Consulta publica da escala por CPF (papel anon). Requer GRANT TO anon.
-- DROP obrigatorio: a funcao passou a retornar jornada_inicio/jornada_fim (OUT parameters mudaram).
DROP FUNCTION IF EXISTS public.escalas_motorista_por_cpf(text, date, date);

CREATE OR REPLACE FUNCTION public.escalas_motorista_por_cpf(p_cpf text, p_data_inicio date DEFAULT CURRENT_DATE, p_data_fim date DEFAULT NULL::date)
 RETURNS TABLE(id uuid, data_escala date, linha_nome character varying, hora_inicio time without time zone, hora_fim time without time zone, numero_ordem text, modelo text, local_inicio text, local_final text, codigo_escala text, em_substituicao boolean, tipo_registro text, local_base text, escala_em_branco boolean, funcionario_nome text, jornada_inicio time without time zone, jornada_fim time without time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_funcionario_id uuid;
    v_nome text;
BEGIN
    IF p_cpf IS NULL OR length(regexp_replace(p_cpf, '\D', '', 'g')) <> 11 THEN
        RAISE EXCEPTION 'CPF invalido.' USING ERRCODE = '22023';
    END IF;

    SELECT f.id, f.nome
    INTO v_funcionario_id, v_nome
    FROM public.funcionarios f
    WHERE regexp_replace(coalesce(f.cpf, ''), '\D', '', 'g')
        = regexp_replace(p_cpf, '\D', '', 'g')
    LIMIT 1;

    IF v_funcionario_id IS NULL THEN
        RAISE EXCEPTION 'CPF nao encontrado.' USING ERRCODE = 'P0002';
    END IF;

    RETURN QUERY
    SELECT
        e.id, e.data_escala, l.nome, e.hora_inicio, e.hora_fim, c.numero_ordem,
        c.modelo, e.local_inicio, e.local_final, eo.codigo,
        coalesce(e.motorista_substituto_id, s.motorista_substituto_id) IS NOT NULL,
        'viagem'::text, eo.local_base, e.escala_em_branco, v_nome,
        eo.hora_inicio_jornada, eo.hora_fim_jornada
    FROM public.escalas_trabalho e
    LEFT JOIN public.linhas l ON l.id = e.linha_id
    LEFT JOIN public.carros c ON c.id = e.carro_id
    LEFT JOIN public.escalas_operacionais eo ON eo.id = e.escala_operacional_id
    LEFT JOIN public.substituicoes_escalas s
        ON s.escala_operacional_id = e.escala_operacional_id
       AND s.data_substituicao = e.data_escala
    WHERE NOT e.escala_em_branco
      AND coalesce(e.motorista_substituto_id, s.motorista_substituto_id, e.motorista_id) = v_funcionario_id
      AND (p_data_inicio IS NULL OR e.data_escala >= p_data_inicio)
      AND (p_data_fim IS NULL OR e.data_escala <= p_data_fim)
      AND public.escala_data_liberada(e.data_escala)
    UNION ALL
    SELECT
        eo.id, dia.data::date, NULL::character varying, NULL::time without time zone,
        NULL::time without time zone, NULL::text, NULL::text, NULL::text, NULL::text,
        eo.codigo, false, 'folga'::text, eo.local_base, false, v_nome,
        eo.hora_inicio_jornada, eo.hora_fim_jornada
    FROM public.escalas_operacionais eo
    CROSS JOIN LATERAL generate_series(
        GREATEST(coalesce(p_data_inicio, CURRENT_DATE), eo.inicio_vigencia)::timestamp,
        LEAST(coalesce(p_data_fim, CURRENT_DATE + 90),
              coalesce(eo.fim_vigencia, coalesce(p_data_fim, CURRENT_DATE + 90)))::timestamp,
        interval '1 day'
    ) AS dia(data)
    WHERE eo.motorista_titular_id = v_funcionario_id
      AND public.escala_operacional_dia_eh_folga(eo.id, dia.data::date)
      AND public.escala_data_liberada(dia.data::date)
    ORDER BY 2, 4 NULLS FIRST;
END;
$function$;

GRANT EXECUTE ON FUNCTION public.escalas_motorista_por_cpf(text, date, date) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';