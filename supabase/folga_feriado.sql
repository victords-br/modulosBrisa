-- Folga de feriado: libera o tipo 'feriado' e faz o feriado contar como dia de folga.

ALTER TABLE public.folgas_escalas
    DROP CONSTRAINT IF EXISTS folgas_escalas_tipo_check;

ALTER TABLE public.folgas_escalas
    ADD CONSTRAINT folgas_escalas_tipo_check
    CHECK (tipo = ANY (ARRAY['folga'::text, 'trabalho'::text, 'feriado'::text]));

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

    SELECT f.tipo
    INTO v_tipo_excecao
    FROM public.folgas_escalas f
    WHERE f.escala_operacional_id = p_escala_operacional_id
      AND f.data_folga = p_data;

    IF FOUND THEN
        RETURN v_tipo_excecao IN ('folga', 'feriado');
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

NOTIFY pgrst, 'reload schema';