-- Recalcula o snapshot de calculo (divisor/salario/valor-hora) de jornadas de um periodo.
-- Uso deliberado e auditado: corrige pontos ja lancados quando se define/corrige
-- um divisor retroativo (ex.: 206 a partir de 16/12) sem afetar o restante do historico.
-- A chamada e restrita a TI.

CREATE OR REPLACE FUNCTION public.recalcular_snapshot_jornadas(
    p_data_ini date,
    p_data_fim date,
    p_funcionario_id uuid DEFAULT NULL
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_afetadas integer := 0;
    v_actor uuid := auth.uid();
BEGIN
    IF NOT public.current_user_sector() = 'TI' THEN
        RAISE EXCEPTION 'Somente o setor TI pode recalcular snapshots de jornadas.';
    END IF;

    IF p_data_ini IS NULL OR p_data_fim IS NULL OR p_data_fim < p_data_ini THEN
        RAISE EXCEPTION 'Informe um periodo valido (data inicial <= data final).';
    END IF;

    -- Libera a trava de imutabilidade apenas para este update controlado.
    PERFORM set_config('app.recalculo_snapshot', 'on', true);

    UPDATE public.jornadas j
    SET divisor_aplicado = x.divisor,
        salario_aplicado = x.salario,
        valor_hora_aplicado = CASE WHEN x.divisor > 0 THEN x.salario / x.divisor ELSE 0 END
    FROM (
        SELECT jj.id,
               public.divisor_cargo_em_data(f.cargo_id, jj.data_jornada) AS divisor,
               COALESCE(c.salario, 0) AS salario
        FROM public.jornadas jj
        JOIN public.funcionarios f ON f.id = jj.funcionario_id
        LEFT JOIN public.cargos c ON c.id = f.cargo_id
        WHERE jj.data_jornada BETWEEN p_data_ini AND p_data_fim
          AND (p_funcionario_id IS NULL OR jj.funcionario_id = p_funcionario_id)
    ) x
    WHERE j.id = x.id;

    GET DIAGNOSTICS v_afetadas = ROW_COUNT;

    INSERT INTO public.audit_logs (actor_id, action, entity, entity_id, metadata)
    VALUES (
        v_actor,
        'recalculo_snapshot',
        'jornadas',
        NULL,
        jsonb_build_object(
            'data_ini', p_data_ini,
            'data_fim', p_data_fim,
            'funcionario_id', p_funcionario_id,
            'afetadas', v_afetadas
        )
    );

    RETURN v_afetadas;
END;
$$;

REVOKE ALL ON FUNCTION public.recalcular_snapshot_jornadas(date, date, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.recalcular_snapshot_jornadas(date, date, uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';