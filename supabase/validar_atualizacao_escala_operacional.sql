-- Troca de titulares entre duas escalas (swap) em uma única transação.
-- Reatribui as viagens de HOJE EM DIANTE para o novo titular de cada escala.
-- Execute após escalas_operacionais.sql e escalas_folgas_automaticas.sql.

-- 1) Bypass ligado apenas durante a RPC de troca (variável de sessão local à transação).
CREATE OR REPLACE FUNCTION public.validar_atualizacao_escala_operacional()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
    IF current_setting('app.bypass_titular', true) = 'on' THEN
        RETURN NEW;
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.escalas_trabalho e
        WHERE e.escala_operacional_id = OLD.id
          AND ( e.motorista_id IS DISTINCT FROM NEW.motorista_titular_id
             OR e.data_escala < NEW.inicio_vigencia
             OR (NEW.fim_vigencia IS NOT NULL AND e.data_escala > NEW.fim_vigencia) )
    ) OR EXISTS (
        SELECT 1 FROM public.folgas_escalas f
        WHERE f.escala_operacional_id = OLD.id
          AND ( f.data_folga < NEW.inicio_vigencia
             OR (NEW.fim_vigencia IS NOT NULL AND f.data_folga > NEW.fim_vigencia) )
    ) OR EXISTS (
        SELECT 1 FROM public.substituicoes_escalas s
        WHERE s.escala_operacional_id = OLD.id
          AND ( s.data_substituicao < NEW.inicio_vigencia
             OR (NEW.fim_vigencia IS NOT NULL AND s.data_substituicao > NEW.fim_vigencia)
             OR s.motorista_substituto_id = NEW.motorista_titular_id )
    ) THEN
        RAISE EXCEPTION 'Não é possível alterar titular ou vigência enquanto houver viagens, folgas ou substituições incompatíveis.';
    END IF;
    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.validar_atualizacao_escala_operacional() FROM PUBLIC, anon, authenticated;

-- 2) Bypass na checagem de sobreposição (a troca é transitóriamente "sobreposta").
CREATE OR REPLACE FUNCTION public.validar_titular_escala_sem_sobreposicao()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_motorista_id uuid;
BEGIN
    IF current_setting('app.bypass_titular', true) = 'on' THEN
        RETURN NEW;
    END IF;

    IF NEW.motorista_substituto_fixo_id IS NOT NULL
       AND NEW.motorista_substituto_fixo_id = NEW.motorista_titular_id THEN
        RAISE EXCEPTION 'O substituto fixo deve ser diferente do motorista titular.';
    END IF;

    FOR v_motorista_id IN
        SELECT DISTINCT ids.motorista_id
        FROM unnest(ARRAY[
            NEW.motorista_titular_id,
            CASE WHEN TG_OP = 'UPDATE' THEN OLD.motorista_titular_id ELSE NULL END
        ]) AS ids(motorista_id)
        WHERE ids.motorista_id IS NOT NULL
        ORDER BY ids.motorista_id
    LOOP
        PERFORM pg_advisory_xact_lock(hashtextextended(v_motorista_id::text, 0));
    END LOOP;

    IF EXISTS (
        SELECT 1 FROM public.escalas_operacionais eo
        WHERE eo.motorista_titular_id = NEW.motorista_titular_id
          AND eo.id IS DISTINCT FROM NEW.id
          AND (NEW.fim_vigencia IS NULL OR eo.inicio_vigencia <= NEW.fim_vigencia)
          AND (eo.fim_vigencia IS NULL OR NEW.inicio_vigencia <= eo.fim_vigencia)
    ) THEN
        RAISE EXCEPTION 'Este motorista já está vinculado a outro código de escala com vigência sobreposta.';
    END IF;

    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.validar_titular_escala_sem_sobreposicao() FROM PUBLIC, anon, authenticated;

-- 3) RPC de troca de titulares entre duas escalas.
CREATE OR REPLACE FUNCTION public.trocar_titulares_escalas(p_escala_a uuid, p_escala_b uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_tit_a uuid;
    v_tit_b uuid;
    v_cod_a text;
    v_cod_b text;
    v_hoje date := CURRENT_DATE;
BEGIN
    IF p_escala_a IS NULL OR p_escala_b IS NULL OR p_escala_a = p_escala_b THEN
        RAISE EXCEPTION 'Selecione duas escalas diferentes para trocar os titulares.';
    END IF;

    IF public.current_user_sector() NOT IN ('Administração', 'Operacional', 'TI') THEN
        RAISE EXCEPTION 'Seu setor não tem permissão para trocar titulares.';
    END IF;

    SELECT motorista_titular_id, codigo INTO v_tit_a, v_cod_a
    FROM public.escalas_operacionais WHERE id = p_escala_a FOR UPDATE;
    SELECT motorista_titular_id, codigo INTO v_tit_b, v_cod_b
    FROM public.escalas_operacionais WHERE id = p_escala_b FOR UPDATE;

    IF v_cod_a IS NULL OR v_cod_b IS NULL THEN
        RAISE EXCEPTION 'Escala não encontrada.';
    END IF;

    PERFORM set_config('app.bypass_titular', 'on', true);
    PERFORM pg_advisory_xact_lock(hashtextextended(coalesce(v_tit_a, p_escala_a)::text, 0));

    UPDATE public.escalas_operacionais SET motorista_titular_id = v_tit_b WHERE id = p_escala_a;
    UPDATE public.escalas_operacionais SET motorista_titular_id = v_tit_a WHERE id = p_escala_b;

    IF v_tit_b IS NOT NULL THEN
        UPDATE public.escalas_trabalho SET motorista_id = v_tit_b
        WHERE escala_operacional_id = p_escala_a
          AND data_escala >= v_hoje
          AND motorista_id IS DISTINCT FROM v_tit_b;
    END IF;

    IF v_tit_a IS NOT NULL THEN
        UPDATE public.escalas_trabalho SET motorista_id = v_tit_a
        WHERE escala_operacional_id = p_escala_b
          AND data_escala >= v_hoje
          AND motorista_id IS DISTINCT FROM v_tit_a;
    END IF;
END;
$$;

GRANT EXECUTE ON FUNCTION public.trocar_titulares_escalas(uuid, uuid) TO authenticated;
NOTIFY pgrst, 'reload schema';
