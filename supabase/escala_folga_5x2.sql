-- Folga 5x2: 4 grupos de folga por escala operacional.
-- Grupos: revezamento (amarelo), dom_dia (verde), sab_dom (vermelho), sab_dia (azul).
-- Ordem de precedência em escala_operacional_dia_eh_folga:
--   exceção manual (folga/feriado) -> escala_folga_config_dia -> padrao_ciclo (retrocompat).
-- Execute depois de escalas_operacionais.sql, escalas_substituto_fixo.sql e folga_feriado.sql.

CREATE TABLE IF NOT EXISTS public.escala_folga_config (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    escala_operacional_id uuid NOT NULL REFERENCES public.escalas_operacionais (id) ON DELETE CASCADE,
    grupo text NOT NULL CHECK (grupo = ANY (ARRAY['revezamento', 'dom_dia', 'sab_dom', 'sab_dia'])),
    dia_fixo smallint CHECK (dia_fixo BETWEEN 1 AND 5),
    equipe text CHECK (equipe = ANY (ARRAY['A', 'B'])),
    data_ancora date,
    data_inicio date NOT NULL,
    data_fim date,
    user_id uuid DEFAULT auth.uid() REFERENCES auth.users (id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (escala_operacional_id, data_inicio)
);

ALTER TABLE public.escala_folga_config ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS escala_folga_config_select ON public.escala_folga_config;
CREATE POLICY escala_folga_config_select ON public.escala_folga_config
    FOR SELECT TO authenticated
    USING (public.current_user_sector() = ANY (ARRAY['Administração', 'Operacional', 'TI']));

DROP POLICY IF EXISTS escala_folga_config_manage ON public.escala_folga_config;
CREATE POLICY escala_folga_config_manage ON public.escala_folga_config
    FOR ALL TO authenticated
    USING (public.current_user_sector() = ANY (ARRAY['Administração', 'Operacional', 'TI']))
    WITH CHECK (public.current_user_sector() = ANY (ARRAY['Administração', 'Operacional', 'TI'])
                AND user_id = auth.uid());

GRANT SELECT, INSERT, UPDATE, DELETE ON public.escala_folga_config TO authenticated;

-- Domingo mensal: seg/sex -> ultimo do mes; ter/qua/qui -> 1o/2o/3o domingo.
CREATE OR REPLACE FUNCTION public.domingo_mensal(p_dia_fixo smallint, p_mes_ref date)
 RETURNS date
 LANGUAGE plpgsql
 IMMUTABLE
AS $function$
DECLARE
    v_ini date := date_trunc('month', p_mes_ref)::date;
    v_ult date;
    v_n smallint;
BEGIN
    IF p_dia_fixo IN (1, 5) THEN
        v_ult := (v_ini + interval '1 month - 1 day')::date;
        RETURN v_ult - EXTRACT(DOW FROM v_ult)::int;
    END IF;
    v_n := CASE p_dia_fixo WHEN 2 THEN 1 WHEN 3 THEN 2 WHEN 4 THEN 3 ELSE 1 END;
    v_ult := v_ini + ((7 - EXTRACT(DOW FROM v_ini)::int) % 7);
    RETURN v_ult + (v_n - 1) * 7;
END;
$function$;

-- Decide a folga pelos 4 grupos. Retorna NULL se nao houver config vigente.
CREATE OR REPLACE FUNCTION public.escala_folga_config_dia(p_escala_id uuid, p_data date)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_grupo text; v_dia smallint; v_equipe text; v_ancora date;
    v_dow int; v_s date; v_mes date;
    v_sem int; v_off int; v_fase int;
BEGIN
    SELECT grupo, dia_fixo, equipe, data_ancora
    INTO v_grupo, v_dia, v_equipe, v_ancora
    FROM public.escala_folga_config
    WHERE escala_operacional_id = p_escala_id
      AND data_inicio <= p_data
      AND (data_fim IS NULL OR p_data <= data_fim)
    ORDER BY data_inicio DESC
    LIMIT 1;

    IF NOT FOUND THEN
        SELECT grupo, dia_fixo, equipe, data_ancora
        INTO v_grupo, v_dia, v_equipe, v_ancora
        FROM public.escala_folga_config
        WHERE escala_operacional_id = p_escala_id
        ORDER BY data_inicio ASC
        LIMIT 1;
    END IF;

    IF NOT FOUND OR p_data IS NULL THEN RETURN NULL; END IF;

    v_dow := EXTRACT(DOW FROM p_data)::int;

    IF v_grupo = 'sab_dom' THEN
        RETURN v_dow IN (6, 0);
    END IF;

    IF v_grupo = 'dom_dia' THEN
        RETURN v_dow = 0 OR v_dow = v_dia;
    END IF;

    IF v_grupo = 'sab_dia' THEN
        IF v_dow = 6 THEN RETURN true; END IF;
        FOREACH v_mes IN ARRAY ARRAY[
            (date_trunc('month', p_data) - interval '1 month')::date,
            date_trunc('month', p_data)::date,
            (date_trunc('month', p_data) + interval '1 month')::date
        ] LOOP
            v_s := public.domingo_mensal(v_dia, v_mes);
            IF p_data BETWEEN v_s AND v_s + v_dia::int THEN
                RETURN v_dow = 0;
            END IF;
        END LOOP;
        RETURN v_dow = v_dia;
    END IF;

    IF v_grupo = 'revezamento' THEN
        IF v_dow = v_dia THEN RETURN true; END IF;
        IF v_dow NOT IN (6, 0) THEN RETURN false; END IF;
        IF v_ancora IS NULL THEN RETURN false; END IF;
        v_sem := floor((p_data - v_ancora)::int / 7.0);
        v_off := CASE WHEN v_equipe = 'B' THEN 3 ELSE 0 END;
        v_fase := ((v_sem + v_off) / 3) % 2;
        IF v_fase = 0 THEN RETURN v_dow = 0; ELSE RETURN v_dow = 6; END IF;
    END IF;

    RETURN NULL;
END;
$function$;

-- Integra a config de grupo com excecao manual e padrao_ciclo (retrocompat).
CREATE OR REPLACE FUNCTION public.escala_operacional_dia_eh_folga(p_escala_operacional_id uuid, p_data date)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_inicio date;
    v_fim date;
    v_padrao text;
    v_tipo_excecao text;
    v_cfg boolean;
BEGIN
    SELECT eo.inicio_vigencia, eo.fim_vigencia, rf.padrao_ciclo
    INTO v_inicio, v_fim, v_padrao
    FROM public.escalas_operacionais eo
    LEFT JOIN public.regras_folga_escalas rf ON rf.id = eo.regra_folga_id
    WHERE eo.id = p_escala_operacional_id;

    IF NOT FOUND OR p_data IS NULL OR p_data < v_inicio
       OR (v_fim IS NOT NULL AND p_data > v_fim) THEN
        RETURN false;
    END IF;

    SELECT f.tipo INTO v_tipo_excecao
    FROM public.folgas_escalas f
    WHERE f.escala_operacional_id = p_escala_operacional_id
      AND f.data_folga = p_data;

    IF FOUND THEN
        RETURN v_tipo_excecao IN ('folga', 'feriado');
    END IF;

    v_cfg := public.escala_folga_config_dia(p_escala_operacional_id, p_data);
    IF v_cfg IS NOT NULL THEN
        RETURN v_cfg;
    END IF;

    IF coalesce(v_padrao, '') = '' THEN
        RETURN false;
    END IF;

    RETURN substring(
        v_padrao
        FROM ((p_data - v_inicio) % length(v_padrao)) + 1
        FOR 1
    ) = 'F';
END;
$function$;

-- RPC de leitura para o frontend (a funcao interna e revogada para authenticated).
CREATE OR REPLACE FUNCTION public.escala_dia_eh_folga(p_escala_operacional_id uuid, p_data date)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
    SELECT public.escala_operacional_dia_eh_folga(p_escala_operacional_id, p_data);
$function$;

REVOKE ALL ON FUNCTION public.escala_dia_eh_folga(uuid, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.escala_dia_eh_folga(uuid, date) TO authenticated;

-- Datas de folga de todas as escalas num periodo (para o card "Folgas previstas").
CREATE OR REPLACE FUNCTION public.escalas_folgas_periodo(p_inicio date, p_fim date)
 RETURNS TABLE(escala_operacional_id uuid, data_folga date)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
    SELECT eo.id AS escala_operacional_id, d::date AS data_folga
    FROM public.escalas_operacionais eo
    CROSS JOIN LATERAL generate_series(p_inicio, p_fim, interval '1 day') AS d
    WHERE public.escala_operacional_dia_eh_folga(eo.id, d::date);
$function$;

REVOKE ALL ON FUNCTION public.escalas_folgas_periodo(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.escalas_folgas_periodo(date, date) TO authenticated;

NOTIFY pgrst, 'reload schema';