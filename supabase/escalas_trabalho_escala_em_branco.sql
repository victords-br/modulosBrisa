-- 1) Recria o gatilho de cobertura com a correção: folga sem substituto => escala em branco.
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

-- 2) Reavalia SÓ as viagens que caem em dia de folga (dispara o gatilho recriado).
UPDATE public.escalas_trabalho e
SET escala_em_branco = e.escala_em_branco
FROM public.escalas_operacionais eo
WHERE e.escala_operacional_id = eo.id
  AND e.motorista_id = eo.motorista_titular_id
  AND public.escala_operacional_dia_eh_folga(eo.id, e.data_escala);

-- 3) Conferência: deve mostrar escala_em_branco = true nas viagens da 0046.32 em 02/01/2027.
SELECT e.data_escala, e.escala_em_branco, e.motorista_substituto_id
FROM public.escalas_trabalho e
JOIN public.escalas_operacionais eo ON eo.id = e.escala_operacional_id
WHERE eo.codigo = '0046.32' AND e.data_escala = '2027-01-02'
ORDER BY e.hora_inicio;