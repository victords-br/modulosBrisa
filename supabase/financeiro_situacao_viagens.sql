-- Executar depois de gratuidade_lancamentos.sql, indicadores_financeiros.sql
-- e financeiro_fonte_unica.sql. Nao preenche nem reclassifica linhas antigas.
BEGIN;
ALTER TABLE public.lancamentos
    ADD COLUMN IF NOT EXISTS situacao_viagem text,
    ADD COLUMN IF NOT EXISTS justificativa_nao_realizada text;

CREATE OR REPLACE FUNCTION public.validar_situacao_viagem_financeira()
RETURNS trigger LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
    v_passageiros integer;
BEGIN
    IF public.current_user_sector() = 'Operacional' THEN
        RAISE EXCEPTION 'O setor Operacional tem acesso somente de leitura.' USING ERRCODE = '42501';
    END IF;
    -- O historico avulso permanece sem classificacao automatica.
    IF NEW.horario_operacao_id IS NULL THEN
        RETURN NEW;
    END IF;
    v_passageiros := coalesce(NEW.quantidade_motorista, 0)
        + coalesce(NEW.quantidade_comum, 0) + coalesce(NEW.quantidade_escolar, 0)
        + coalesce(NEW.quantidade_vt, 0) + coalesce(NEW.gratuidade_total, 0);
    IF NEW.km_rodado IS NULL OR NEW.km_rodado < 0 THEN
        RAISE EXCEPTION 'Informe o KM realizado. Zero exige justificativa de viagem não realizada.' USING ERRCODE = '22023';
    END IF;
    IF NEW.km_rodado = 0 THEN
        NEW.justificativa_nao_realizada := nullif(btrim(NEW.justificativa_nao_realizada), '');
        IF NEW.justificativa_nao_realizada IS NULL THEN
            RAISE EXCEPTION 'Viagem com KM zero: informe a justificativa de não realização.' USING ERRCODE = '22023';
        END IF;
        IF length(NEW.justificativa_nao_realizada) > 1000 THEN
            RAISE EXCEPTION 'A justificativa deve ter até 1000 caracteres.' USING ERRCODE = '22023';
        END IF;
        -- Nunca apagar passageiros ou receita para transformar uma viagem em cancelada.
        IF v_passageiros <> 0 OR coalesce(NEW.valor_garagem, 0) <> 0
            OR coalesce(NEW.valor_excesso, 0) <> 0 OR coalesce(NEW.comum, 0) <> 0
            OR coalesce(NEW.escolar, 0) <> 0 OR coalesce(NEW.vt, 0) <> 0
            OR coalesce(NEW.pagantes, 0) <> 0 OR coalesce(NEW.quantidade_pagantes, 0) <> 0
            OR coalesce(NEW.qtd_idoso, 0) + coalesce(NEW.qtd_pne, 0)
               + coalesce(NEW.qtd_pne_ac, 0) + coalesce(NEW.qtd_policia, 0)
               + coalesce(NEW.qtd_correio, 0) + coalesce(NEW.qtd_func, 0) <> 0 THEN
            RAISE EXCEPTION 'Uma viagem não realizada não pode ter passageiros ou receita. Confira o KM e os valores; nenhum campo será zerado automaticamente.' USING ERRCODE = '22023';
        END IF;
        NEW.situacao_viagem := 'nao_realizada';
    ELSE
        IF v_passageiros = 0 THEN
            IF NEW.situacao_viagem IS DISTINCT FROM 'improdutiva' THEN
                RAISE EXCEPTION 'Confirme individualmente a viagem realizada sem passageiros.' USING ERRCODE = '22023';
            END IF;
            NEW.situacao_viagem := 'improdutiva';
        ELSE
            NEW.situacao_viagem := 'realizada';
        END IF;
        NEW.justificativa_nao_realizada := NULL;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS lancamentos_validar_situacao_viagem ON public.lancamentos;
CREATE TRIGGER lancamentos_validar_situacao_viagem
BEFORE INSERT OR UPDATE ON public.lancamentos
FOR EACH ROW EXECUTE FUNCTION public.validar_situacao_viagem_financeira();

-- RPC nova, com o mesmo calculo de tarifas da gravacao existente.
CREATE OR REPLACE FUNCTION public.salvar_viagens_com_situacao(
    p_data_op date, p_linha_id integer, p_viagens jsonb
)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_tarifas public.configuracao_tarifas_lancamentos%ROWTYPE;
    v_viagem jsonb;
    v_horario public.horarios_operacao%ROWTYPE;
    v_motorista integer;
    v_comum integer;
    v_escolar integer;
    v_vt integer;
    v_pagantes integer;
    v_gratuidade integer;
    v_excesso numeric;
    v_km numeric;
    v_quantidades integer[];
    v_total integer := 0;
BEGIN
    IF coalesce(public.current_user_sector(), '') NOT IN ('Administração', 'Financeiro', 'TI') THEN
        RAISE EXCEPTION 'Seu setor não pode criar lançamentos por viagem.' USING ERRCODE = '42501';
    END IF;
    IF p_data_op IS NULL OR p_linha_id IS NULL
        OR jsonb_typeof(p_viagens) IS DISTINCT FROM 'array' THEN
        RAISE EXCEPTION 'Dados inválidos para os lançamentos por viagem.' USING ERRCODE = '22023';
    END IF;
    IF jsonb_array_length(p_viagens) = 0 THEN
        RAISE EXCEPTION 'Não há viagens confirmadas ou alteradas para salvar.' USING ERRCODE = '22023';
    END IF;
    IF EXISTS (
        SELECT 1 FROM jsonb_array_elements(p_viagens) j
        GROUP BY j->>'horario_operacao_id' HAVING count(*) > 1
    ) THEN
        RAISE EXCEPTION 'O mesmo trecho foi enviado mais de uma vez.' USING ERRCODE = '22023';
    END IF;
    SELECT * INTO v_tarifas FROM public.configuracao_tarifas_lancamentos WHERE id = 1;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Configure as tarifas antes de lançar viagens.' USING ERRCODE = '22023';
    END IF;
    FOR v_viagem IN SELECT value FROM jsonb_array_elements(p_viagens)
    LOOP
        SELECT * INTO v_horario FROM public.horarios_operacao ho
        WHERE ho.id = nullif(v_viagem->>'horario_operacao_id', '')::bigint
          AND ho.linha_id = p_linha_id
          AND ho.tipo_dia_id = public.tipo_dia_por_data(p_data_op);
        IF NOT FOUND THEN
            RAISE EXCEPTION 'O trecho não pertence à linha e ao tipo de dia selecionados.' USING ERRCODE = '22023';
        END IF;
        v_motorista := coalesce(nullif(v_viagem->>'quantidade_motorista', '')::integer, 0);
        v_comum := coalesce(nullif(v_viagem->>'quantidade_comum', '')::integer, 0);
        v_escolar := coalesce(nullif(v_viagem->>'quantidade_escolar', '')::integer, 0);
        v_vt := coalesce(nullif(v_viagem->>'quantidade_vt', '')::integer, 0);
        v_pagantes := coalesce(nullif(v_viagem->>'quantidade_pagantes', '')::integer, 0);
        v_gratuidade := coalesce(nullif(v_viagem->>'gratuidade_total', '')::integer, 0);
        v_excesso := coalesce(nullif(v_viagem->>'valor_excesso', '')::numeric, 0);
        -- A distancia prevista nao e usada implicitamente como KM realizado pela API.
        v_km := nullif(v_viagem->>'km_rodado', '')::numeric;
        v_quantidades := ARRAY[
            coalesce(nullif(v_viagem->>'qtd_idoso', '')::integer, 0),
            coalesce(nullif(v_viagem->>'qtd_pne', '')::integer, 0),
            coalesce(nullif(v_viagem->>'qtd_pne_ac', '')::integer, 0),
            coalesce(nullif(v_viagem->>'qtd_policia', '')::integer, 0),
            coalesce(nullif(v_viagem->>'qtd_correio', '')::integer, 0),
            coalesce(nullif(v_viagem->>'qtd_func', '')::integer, 0)
        ];
        IF least(v_motorista, v_comum, v_escolar, v_vt, v_pagantes, v_gratuidade, v_excesso) < 0
            OR EXISTS (SELECT 1 FROM unnest(v_quantidades) q WHERE q < 0) THEN
            RAISE EXCEPTION 'Quantidades e valores não podem ser negativos.' USING ERRCODE = '22023';
        END IF;
        INSERT INTO public.lancamentos (
            user_id, setor_id, data_op, linha_id, horario_operacao_id, hora_inicio, hora_fim,
            quantidade_motorista, valor_garagem, valor_city, valor_excesso,
            quantidade_comum, quantidade_escolar, quantidade_vt, quantidade_pagantes,
            comum, escolar, vt, pagantes, km_rodado, gratuidade_total,
            qtd_idoso, qtd_pne, qtd_pne_ac, qtd_policia, qtd_correio, qtd_func,
            situacao_viagem, justificativa_nao_realizada
        ) VALUES (
            auth.uid(), public.current_user_sector_id(), p_data_op, p_linha_id, v_horario.id,
            v_horario.horario_saida, v_horario.horario_chegada,
            v_motorista, v_motorista * v_tarifas.valor_pagantes,
            v_comum * v_tarifas.valor_comum + v_escolar * v_tarifas.valor_escolar + v_vt * v_tarifas.valor_vt,
            v_excesso, v_comum, v_escolar, v_vt, v_pagantes,
            v_comum * v_tarifas.valor_comum, v_escolar * v_tarifas.valor_escolar,
            v_vt * v_tarifas.valor_vt, v_pagantes * v_tarifas.valor_pagantes,
            v_km, v_gratuidade, v_quantidades[1], v_quantidades[2], v_quantidades[3],
            v_quantidades[4], v_quantidades[5], v_quantidades[6],
            CASE WHEN coalesce((v_viagem->>'confirmar_sem_passageiros')::boolean, false)
                THEN 'improdutiva' ELSE NULL END,
            v_viagem->>'justificativa_nao_realizada'
        )
        ON CONFLICT (data_op, horario_operacao_id) WHERE horario_operacao_id IS NOT NULL
        DO UPDATE SET
            linha_id = EXCLUDED.linha_id, hora_inicio = EXCLUDED.hora_inicio, hora_fim = EXCLUDED.hora_fim,
            quantidade_motorista = EXCLUDED.quantidade_motorista, valor_garagem = EXCLUDED.valor_garagem,
            valor_city = EXCLUDED.valor_city, valor_excesso = EXCLUDED.valor_excesso,
            quantidade_comum = EXCLUDED.quantidade_comum, quantidade_escolar = EXCLUDED.quantidade_escolar,
            quantidade_vt = EXCLUDED.quantidade_vt, quantidade_pagantes = EXCLUDED.quantidade_pagantes,
            comum = EXCLUDED.comum, escolar = EXCLUDED.escolar, vt = EXCLUDED.vt, pagantes = EXCLUDED.pagantes,
            km_rodado = EXCLUDED.km_rodado, gratuidade_total = EXCLUDED.gratuidade_total,
            qtd_idoso = EXCLUDED.qtd_idoso, qtd_pne = EXCLUDED.qtd_pne, qtd_pne_ac = EXCLUDED.qtd_pne_ac,
            qtd_policia = EXCLUDED.qtd_policia, qtd_correio = EXCLUDED.qtd_correio, qtd_func = EXCLUDED.qtd_func,
            situacao_viagem = EXCLUDED.situacao_viagem,
            justificativa_nao_realizada = EXCLUDED.justificativa_nao_realizada;
        v_total := v_total + 1;
    END LOOP;
    RETURN v_total;
END;
$$;

-- Mantem a auditoria anterior, retirando da fila de "vazios" as nao realizadas justificadas.
CREATE OR REPLACE FUNCTION public.auditar_viagens_com_situacao(p_data_inicio date, p_data_fim date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_resultado jsonb;
    v_justificadas jsonb;
BEGIN
    -- A RPC original valida Administracao/TI antes de retornar qualquer dado.
    v_resultado := public.auditar_lancamentos_financeiros(p_data_inicio, p_data_fim);
    SELECT coalesce(jsonb_agg(p || jsonb_build_object(
        'justificativa', l.justificativa_nao_realizada, 'status', 'NÃO REALIZADA'
    )), '[]'::jsonb) INTO v_justificadas
    FROM jsonb_array_elements(v_resultado->'pendencias') p
    JOIN public.lancamentos l ON l.data_op = (p->>'data')::date
        AND l.horario_operacao_id = (p->>'horario_operacao_id')::bigint
    WHERE l.situacao_viagem = 'nao_realizada' AND l.km_rodado = 0
      AND nullif(btrim(l.justificativa_nao_realizada), '') IS NOT NULL;
    v_resultado := jsonb_set(v_resultado, '{pendencias}', (
        SELECT coalesce(jsonb_agg(p), '[]'::jsonb)
        FROM jsonb_array_elements(v_resultado->'pendencias') p
        WHERE NOT EXISTS (
            SELECT 1 FROM jsonb_array_elements(v_justificadas) j
            WHERE j->>'data' = p->>'data'
              AND j->>'horario_operacao_id' = p->>'horario_operacao_id'
        )
    ));
    v_resultado := jsonb_set(v_resultado, '{resumo,lancados_vazios}',
        to_jsonb((v_resultado->'resumo'->>'lancados_vazios')::integer - jsonb_array_length(v_justificadas)));
    RETURN v_resultado || jsonb_build_object('nao_realizadas', v_justificadas);
END;
$$;

REVOKE ALL ON FUNCTION public.validar_situacao_viagem_financeira() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.salvar_viagens_com_situacao(date, integer, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.auditar_viagens_com_situacao(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.salvar_viagens_com_situacao(date, integer, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.auditar_viagens_com_situacao(date, date) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
