-- Ajusta os gatilhos de cobertura para o revezamento de folgas entre escalas.
-- Em folga: usa o titular da escala substituta (revezamento) -> substituto fixo -> em branco.
-- Em dia normal: se a escala doou o titular (cobriu outra), deixa o dia em branco.
-- Execute DEPOIS de escalas_substituto_fixo.sql e escala_revezamento_folga.sql.

CREATE OR REPLACE FUNCTION public.validar_viagem_escala_titular()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_titular_id uuid;
    v_substituto_fixo_id uuid;
    v_substituto_revezamento uuid;
    v_inicio date;
    v_fim date;
BEGIN
    NEW.escala_em_branco := false;
    IF NEW.escala_operacional_id IS NULL THEN
        IF NEW.motorista_substituto_id IS NOT NULL THEN
            RAISE EXCEPTION 'A substituição precisa estar vinculada a uma escala operacional.';
        END IF;
        RETURN NEW;
    END IF;

    SELECT motorista_titular_id, motorista_substituto_fixo_id, inicio_vigencia, fim_vigencia
    INTO v_titular_id, v_substituto_fixo_id, v_inicio, v_fim
    FROM public.escalas_operacionais
    WHERE id = NEW.escala_operacional_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'A escala operacional selecionada não existe.';
    END IF;

    IF NEW.motorista_id IS DISTINCT FROM v_titular_id THEN
        RAISE EXCEPTION 'A viagem vinculada deve manter o motorista titular da escala.';
    END IF;

    IF NEW.data_escala < v_inicio OR (v_fim IS NOT NULL AND NEW.data_escala > v_fim) THEN
        RAISE EXCEPTION 'A data da viagem deve estar dentro da vigência da escala.';
    END IF;

    IF public.escala_operacional_dia_eh_folga(NEW.escala_operacional_id, NEW.data_escala) THEN
        v_substituto_revezamento := public.escala_substituto_revezamento(NEW.escala_operacional_id, NEW.data_escala);
        IF v_substituto_revezamento IS NOT NULL AND v_substituto_revezamento <> v_titular_id THEN
            NEW.motorista_substituto_id := v_substituto_revezamento;
        ELSIF v_substituto_fixo_id IS NOT NULL AND v_substituto_fixo_id <> v_titular_id
              AND public.motorista_disponivel_em_data(v_substituto_fixo_id, NEW.data_escala, NEW.escala_operacional_id, NEW.id) THEN
            NEW.motorista_substituto_id := v_substituto_fixo_id;
        ELSE
            NEW.motorista_substituto_id := NULL;
            NEW.escala_em_branco := true;
        END IF;
        RETURN NEW;
    END IF;

    IF public.escala_dia_revezamento_doada(NEW.escala_operacional_id, NEW.data_escala) THEN
        NEW.escala_em_branco := true;
    END IF;
    NEW.motorista_substituto_id := NULL;
    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.validar_viagem_escala_titular() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.validar_substituicao_escala()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_titular_id uuid;
    v_substituto_revezamento uuid;
    v_inicio date;
    v_fim date;
BEGIN
    SELECT motorista_titular_id, inicio_vigencia, fim_vigencia
    INTO v_titular_id, v_inicio, v_fim
    FROM public.escalas_operacionais
    WHERE id = NEW.escala_operacional_id;

    IF NOT FOUND OR NEW.data_substituicao < v_inicio
       OR (v_fim IS NOT NULL AND NEW.data_substituicao > v_fim) THEN
        RAISE EXCEPTION 'A substituição deve ocorrer durante a vigência da escala.';
    END IF;

    IF NEW.motorista_substituto_id = v_titular_id THEN
        RAISE EXCEPTION 'O substituto deve ser diferente do motorista titular.';
    END IF;

    IF public.escala_operacional_dia_eh_folga(NEW.escala_operacional_id, NEW.data_substituicao) THEN
        v_substituto_revezamento := public.escala_substituto_revezamento(NEW.escala_operacional_id, NEW.data_substituicao);
        IF v_substituto_revezamento IS NOT NULL THEN
            NEW.motorista_substituto_id := v_substituto_revezamento;
        END IF;
    END IF;

    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.validar_substituicao_escala() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.sincronizar_viagens_escala_operacional(
    p_escala_operacional_id uuid,
    p_data date DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    UPDATE public.escalas_trabalho
    SET motorista_substituto_id = NULL
    WHERE escala_operacional_id = p_escala_operacional_id
      AND (p_data IS NULL OR data_escala = p_data);
END;
$$;
REVOKE ALL ON FUNCTION public.sincronizar_viagens_escala_operacional(uuid, date) FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';