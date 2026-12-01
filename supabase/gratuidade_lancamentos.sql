-- Controle Financeiro: gratuidade (fluxo de passageiros por viagem)
--
-- Objetivo: registrar quantos passageiros viajaram em cada categoria de gratuidade,
-- para medir o fluxo de clientes por trecho/linha. Apenas QUANTIDADE (não há valor em R$):
--   IDOSO, PNE, PNE AC, POLÍCIA, CORREIO, FUNC
-- e o TOTAL GRATUIDADE, que é a soma das seis categorias (coluna gerada).
--
-- Execute este script POR ÚLTIMO (depois de horarios_operacao.sql). É idempotente.
--
-- Observação: o formulário de lançamento por viagem da grade e o lançamento avulso
-- (legado) foram atualizados para gravar e devolver estas quantidades.

-- 1) Colunas de quantidade de gratuidade ----------------------------------------------------
ALTER TABLE public.lancamentos
    ADD COLUMN IF NOT EXISTS qtd_idoso integer NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS qtd_pne integer NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS qtd_pne_ac integer NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS qtd_policia integer NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS qtd_correio integer NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS qtd_func integer NOT NULL DEFAULT 0;

-- 2) Total da gratuidade (soma das categorias) ---------------------------------------------
ALTER TABLE public.lancamentos
    ADD COLUMN IF NOT EXISTS total_gratuidade integer
        GENERATED ALWAYS AS (
            qtd_idoso + qtd_pne + qtd_pne_ac + qtd_policia + qtd_correio + qtd_func
        ) STORED;

-- 2.1) Gratuidade em valor único (uso atual) ------------------------------------------------
-- Enquanto o detalhamento por categoria está desativado na interface, o TOTAL da gratuidade
-- é digitado diretamente e guardado aqui. As colunas por categoria acima continuam existindo
-- (serão usadas futuramente).
ALTER TABLE public.lancamentos
    ADD COLUMN IF NOT EXISTS gratuidade_total integer NOT NULL DEFAULT 0;

-- 2.2) Total de passageiros = motorista + comum + escolar + VT + gratuidade -----------------
ALTER TABLE public.lancamentos
    ADD COLUMN IF NOT EXISTS total_passageiros integer
        GENERATED ALWAYS AS (
            quantidade_motorista + quantidade_comum + quantidade_escolar
            + quantidade_vt + gratuidade_total
        ) STORED;

-- Atualiza a expressão caso a coluna já tenha sido criada por uma versão anterior deste script.
ALTER TABLE public.lancamentos
    ALTER COLUMN total_passageiros SET EXPRESSION AS (
        quantidade_motorista + quantidade_comum + quantidade_escolar
        + quantidade_vt + gratuidade_total
    );

-- 2.3) Migra o total já lançado por categoria para o novo campo único (sem perder histórico).
UPDATE public.lancamentos
SET gratuidade_total = total_gratuidade
WHERE gratuidade_total = 0
  AND total_gratuidade > 0;

-- 3) Gravação por viagem (grade operacional) com gratuidade ---------------------------------
CREATE OR REPLACE FUNCTION public.salvar_lancamentos_por_viagem(
    p_data_op date,
    p_linha_id integer,
    p_viagens jsonb
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_setor text := public.current_user_sector();
    v_tipo_dia smallint;
    v_tarifas public.configuracao_tarifas_lancamentos%ROWTYPE;
    v_viagem jsonb;
    v_horario_operacao_id bigint;
    v_hora_inicio time;
    v_hora_fim time;
    v_km_grade numeric;
    v_quantidade_motorista integer;
    v_valor_garagem numeric;
    v_valor_excesso numeric;
    v_km_rodado numeric;
    v_valor_city numeric;
    v_quantidade_comum integer;
    v_quantidade_escolar integer;
    v_quantidade_pagantes integer;
    v_quantidade_vt integer;
    v_qtd_idoso integer;
    v_qtd_pne integer;
    v_qtd_pne_ac integer;
    v_qtd_policia integer;
    v_qtd_correio integer;
    v_qtd_func integer;
    v_gratuidade_total integer;
    v_total integer := 0;
BEGIN
    IF coalesce(v_setor, '') NOT IN ('Administração', 'Financeiro', 'TI') THEN
        RAISE EXCEPTION 'Seu setor não pode criar lançamentos por viagem.' USING ERRCODE = '42501';
    END IF;
    IF p_data_op IS NULL OR p_linha_id IS NULL OR jsonb_typeof(p_viagens) IS DISTINCT FROM 'array' THEN
        RAISE EXCEPTION 'Dados inválidos para os lançamentos por viagem.' USING ERRCODE = '22023';
    END IF;
    IF jsonb_array_length(p_viagens) = 0 THEN
        RAISE EXCEPTION 'Não há viagens para lançar.' USING ERRCODE = '22023';
    END IF;

    v_tipo_dia := public.tipo_dia_por_data(p_data_op);

    SELECT * INTO v_tarifas
    FROM public.configuracao_tarifas_lancamentos
    WHERE id = 1;

    FOR v_viagem IN SELECT value FROM jsonb_array_elements(p_viagens)
    LOOP
        v_horario_operacao_id := nullif(v_viagem->>'horario_operacao_id', '')::bigint;
        IF v_horario_operacao_id IS NULL THEN
            RAISE EXCEPTION 'Uma viagem está sem vínculo com o trecho da grade.' USING ERRCODE = '22023';
        END IF;

        SELECT ho.horario_saida, ho.horario_chegada, ho.distancia_km
        INTO v_hora_inicio, v_hora_fim, v_km_grade
        FROM public.horarios_operacao ho
        WHERE ho.id = v_horario_operacao_id
          AND ho.linha_id = p_linha_id
          AND ho.tipo_dia_id = v_tipo_dia;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'O trecho informado não pertence à linha e ao tipo de dia da data selecionada.' USING ERRCODE = '22023';
        END IF;

        v_quantidade_motorista := coalesce(nullif(v_viagem->>'quantidade_motorista', '')::integer, 0);
        v_valor_excesso := coalesce(nullif(v_viagem->>'valor_excesso', '')::numeric, 0);
        v_km_rodado := coalesce(nullif(v_viagem->>'km_rodado', '')::numeric, v_km_grade);
        v_quantidade_comum := coalesce(nullif(v_viagem->>'quantidade_comum', '')::integer, 0);
        v_quantidade_escolar := coalesce(nullif(v_viagem->>'quantidade_escolar', '')::integer, 0);
        v_quantidade_pagantes := coalesce(nullif(v_viagem->>'quantidade_pagantes', '')::integer, 0);
        v_quantidade_vt := coalesce(nullif(v_viagem->>'quantidade_vt', '')::integer, 0);
        v_qtd_idoso := coalesce(nullif(v_viagem->>'qtd_idoso', '')::integer, 0);
        v_qtd_pne := coalesce(nullif(v_viagem->>'qtd_pne', '')::integer, 0);
        v_qtd_pne_ac := coalesce(nullif(v_viagem->>'qtd_pne_ac', '')::integer, 0);
        v_qtd_policia := coalesce(nullif(v_viagem->>'qtd_policia', '')::integer, 0);
        v_qtd_correio := coalesce(nullif(v_viagem->>'qtd_correio', '')::integer, 0);
        v_qtd_func := coalesce(nullif(v_viagem->>'qtd_func', '')::integer, 0);
        v_gratuidade_total := coalesce(nullif(v_viagem->>'gratuidade_total', '')::integer, 0);

        v_valor_garagem := v_quantidade_motorista * v_tarifas.valor_pagantes;

        v_valor_city := v_quantidade_comum * v_tarifas.valor_comum
            + v_quantidade_escolar * v_tarifas.valor_escolar
            + v_quantidade_vt * v_tarifas.valor_vt;

        IF v_quantidade_motorista < 0 OR v_valor_excesso < 0 OR v_km_rodado < 0
           OR v_quantidade_comum < 0 OR v_quantidade_escolar < 0
           OR v_quantidade_pagantes < 0 OR v_quantidade_vt < 0
           OR v_qtd_idoso < 0 OR v_qtd_pne < 0 OR v_qtd_pne_ac < 0
           OR v_qtd_policia < 0 OR v_qtd_correio < 0 OR v_qtd_func < 0
           OR v_gratuidade_total < 0 THEN
            RAISE EXCEPTION 'Valores, quilometragem e quantidades não podem ser negativos.' USING ERRCODE = '22023';
        END IF;

        INSERT INTO public.lancamentos (
            user_id, setor_id, data_op, linha_id, horario_operacao_id, hora_inicio, hora_fim,
            valor_garagem, quantidade_motorista, valor_city, valor_excesso, comum, escolar, pagantes, vt,
            quantidade_comum, quantidade_escolar, quantidade_pagantes, quantidade_vt, km_rodado,
            qtd_idoso, qtd_pne, qtd_pne_ac, qtd_policia, qtd_correio, qtd_func,
            gratuidade_total
        ) VALUES (
            auth.uid(), public.current_user_sector_id(), p_data_op, p_linha_id, v_horario_operacao_id,
            v_hora_inicio, v_hora_fim, v_valor_garagem, v_quantidade_motorista, v_valor_city, v_valor_excesso,
            v_quantidade_comum * v_tarifas.valor_comum,
            v_quantidade_escolar * v_tarifas.valor_escolar,
            v_quantidade_pagantes * v_tarifas.valor_pagantes,
            v_quantidade_vt * v_tarifas.valor_vt,
            v_quantidade_comum, v_quantidade_escolar, v_quantidade_pagantes, v_quantidade_vt, v_km_rodado,
            v_qtd_idoso, v_qtd_pne, v_qtd_pne_ac, v_qtd_policia, v_qtd_correio, v_qtd_func,
            v_gratuidade_total
        )
        ON CONFLICT (data_op, horario_operacao_id) WHERE horario_operacao_id IS NOT NULL
        DO UPDATE SET
            data_op = EXCLUDED.data_op,
            linha_id = EXCLUDED.linha_id,
            valor_garagem = EXCLUDED.valor_garagem,
            quantidade_motorista = EXCLUDED.quantidade_motorista,
            valor_city = EXCLUDED.valor_city,
            valor_excesso = EXCLUDED.valor_excesso,
            comum = EXCLUDED.comum,
            escolar = EXCLUDED.escolar,
            pagantes = EXCLUDED.pagantes,
            vt = EXCLUDED.vt,
            quantidade_comum = EXCLUDED.quantidade_comum,
            quantidade_escolar = EXCLUDED.quantidade_escolar,
            quantidade_pagantes = EXCLUDED.quantidade_pagantes,
            quantidade_vt = EXCLUDED.quantidade_vt,
            km_rodado = EXCLUDED.km_rodado,
            qtd_idoso = EXCLUDED.qtd_idoso,
            qtd_pne = EXCLUDED.qtd_pne,
            qtd_pne_ac = EXCLUDED.qtd_pne_ac,
            qtd_policia = EXCLUDED.qtd_policia,
            qtd_correio = EXCLUDED.qtd_correio,
            qtd_func = EXCLUDED.qtd_func,
            gratuidade_total = EXCLUDED.gratuidade_total,
            hora_inicio = EXCLUDED.hora_inicio,
            hora_fim = EXCLUDED.hora_fim;

        v_total := v_total + 1;
    END LOOP;

    RETURN v_total;
END;
$$;

-- 4) Gravação avulsa (legado) com gratuidade -------------------------------------------------
CREATE OR REPLACE FUNCTION public.salvar_lancamento(p_lancamento_id uuid, p_dados jsonb)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_setor text := public.current_user_sector();
    v_lancamento_id uuid;
    v_linha_id integer := nullif(p_dados->>'linha_id', '')::integer;
    v_valor_excesso numeric := coalesce(nullif(p_dados->>'valor_excesso', '')::numeric, 0);
    v_km_rodado numeric := coalesce(nullif(p_dados->>'km_rodado', '')::numeric, 0);
    v_quantidade_motorista integer := coalesce(nullif(p_dados->>'quantidade_motorista', '')::integer, 0);
    v_qtd_idoso integer := coalesce(nullif(p_dados->>'qtd_idoso', '')::integer, 0);
    v_qtd_pne integer := coalesce(nullif(p_dados->>'qtd_pne', '')::integer, 0);
    v_qtd_pne_ac integer := coalesce(nullif(p_dados->>'qtd_pne_ac', '')::integer, 0);
    v_qtd_policia integer := coalesce(nullif(p_dados->>'qtd_policia', '')::integer, 0);
    v_qtd_correio integer := coalesce(nullif(p_dados->>'qtd_correio', '')::integer, 0);
    v_qtd_func integer := coalesce(nullif(p_dados->>'qtd_func', '')::integer, 0);
    v_gratuidade_total integer := coalesce(nullif(p_dados->>'gratuidade_total', '')::integer, 0);
    v_tarifa_pagantes numeric;
    v_valor_garagem numeric;
    v_valor_city numeric := coalesce(nullif(p_dados->>'comum', '')::numeric, 0)
        + coalesce(nullif(p_dados->>'escolar', '')::numeric, 0)
        + coalesce(nullif(p_dados->>'vt', '')::numeric, 0);
BEGIN
    IF jsonb_typeof(p_dados) <> 'object' THEN
        RAISE EXCEPTION 'Dados inválidos para o lançamento.' USING ERRCODE = '22023';
    END IF;

    IF v_quantidade_motorista < 0 OR v_valor_excesso < 0 OR v_km_rodado < 0
       OR v_qtd_idoso < 0 OR v_qtd_pne < 0 OR v_qtd_pne_ac < 0
       OR v_qtd_policia < 0 OR v_qtd_correio < 0 OR v_qtd_func < 0
       OR v_gratuidade_total < 0 THEN
        RAISE EXCEPTION 'Quantidades e valores não podem ser negativos.' USING ERRCODE = '22023';
    END IF;

    SELECT valor_pagantes INTO v_tarifa_pagantes
    FROM public.configuracao_tarifas_lancamentos
    WHERE id = 1;
    v_tarifa_pagantes := coalesce(v_tarifa_pagantes, 0);
    v_valor_garagem := v_quantidade_motorista * v_tarifa_pagantes;

    IF p_lancamento_id IS NULL THEN
        IF coalesce(v_setor, '') NOT IN ('Administração', 'Financeiro', 'TI') THEN
            RAISE EXCEPTION 'Somente Administração e Financeiro podem criar lançamentos.' USING ERRCODE = '42501';
        END IF;

        INSERT INTO public.lancamentos (
            user_id, setor_id, data_op, linha_id, valor_garagem, quantidade_motorista, valor_city,
            valor_excesso, comum, escolar, pagantes, vt, km_rodado,
            qtd_idoso, qtd_pne, qtd_pne_ac, qtd_policia, qtd_correio, qtd_func,
            gratuidade_total
        ) VALUES (
            auth.uid(), public.current_user_sector_id(),
            (p_dados->>'data_op')::date, v_linha_id,
            v_valor_garagem, v_quantidade_motorista,
            v_valor_city,
            v_valor_excesso,
            coalesce(nullif(p_dados->>'comum', '')::numeric, 0),
            coalesce(nullif(p_dados->>'escolar', '')::numeric, 0),
            coalesce(nullif(p_dados->>'pagantes', '')::numeric, 0),
            coalesce(nullif(p_dados->>'vt', '')::numeric, 0),
            v_km_rodado,
            v_qtd_idoso, v_qtd_pne, v_qtd_pne_ac, v_qtd_policia, v_qtd_correio, v_qtd_func,
            v_gratuidade_total
        ) RETURNING id INTO v_lancamento_id;

        RETURN v_lancamento_id;
    END IF;

    IF coalesce(v_setor, '') NOT IN ('Administração', 'Financeiro', 'Operacional', 'TI') THEN
        RAISE EXCEPTION 'Seu setor não pode editar lançamentos.' USING ERRCODE = '42501';
    END IF;

    IF v_setor = 'Operacional' THEN
        UPDATE public.lancamentos
        SET linha_id = v_linha_id,
            valor_excesso = v_valor_excesso,
            km_rodado = v_km_rodado
        WHERE id = p_lancamento_id;
    ELSE
        UPDATE public.lancamentos
        SET data_op = (p_dados->>'data_op')::date,
            linha_id = v_linha_id,
            valor_garagem = v_valor_garagem,
            quantidade_motorista = v_quantidade_motorista,
            valor_city = v_valor_city,
            valor_excesso = v_valor_excesso,
            comum = coalesce(nullif(p_dados->>'comum', '')::numeric, 0),
            escolar = coalesce(nullif(p_dados->>'escolar', '')::numeric, 0),
            pagantes = coalesce(nullif(p_dados->>'pagantes', '')::numeric, 0),
            vt = coalesce(nullif(p_dados->>'vt', '')::numeric, 0),
            km_rodado = v_km_rodado,
            qtd_idoso = v_qtd_idoso,
            qtd_pne = v_qtd_pne,
            qtd_pne_ac = v_qtd_pne_ac,
            qtd_policia = v_qtd_policia,
            qtd_correio = v_qtd_correio,
            qtd_func = v_qtd_func,
            gratuidade_total = v_gratuidade_total
        WHERE id = p_lancamento_id;
    END IF;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Lançamento não encontrado.' USING ERRCODE = 'P0002';
    END IF;

    RETURN p_lancamento_id;
END;
$$;

REVOKE ALL ON FUNCTION public.salvar_lancamentos_por_viagem(date, integer, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.salvar_lancamento(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.salvar_lancamentos_por_viagem(date, integer, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.salvar_lancamento(uuid, jsonb) TO authenticated;

NOTIFY pgrst, 'reload schema';
