-- Snapshot de calculo por jornada (valores congelados no lancamento).

ALTER TABLE public.jornadas
    ADD COLUMN IF NOT EXISTS divisor_aplicado integer,
    ADD COLUMN IF NOT EXISTS valor_hora_aplicado numeric,
    ADD COLUMN IF NOT EXISTS salario_aplicado numeric;

CREATE OR REPLACE FUNCTION public.snapshot_jornada()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_cargo_id integer;
    v_salario numeric(12,2);
    v_divisor integer;
    v_recalc boolean := current_setting('app.recalculo_snapshot', true) = 'on';
BEGIN
    IF TG_OP = 'UPDATE' AND OLD.divisor_aplicado IS NOT NULL AND NOT v_recalc THEN
        IF (NEW.divisor_aplicado IS NOT NULL AND NEW.divisor_aplicado IS DISTINCT FROM OLD.divisor_aplicado)
           OR (NEW.valor_hora_aplicado IS NOT NULL AND NEW.valor_hora_aplicado IS DISTINCT FROM OLD.valor_hora_aplicado)
           OR (NEW.salario_aplicado IS NOT NULL AND NEW.salario_aplicado IS DISTINCT FROM OLD.salario_aplicado) THEN
            RAISE EXCEPTION 'Os valores de calculo (divisor/valor-hora/salario) sao imutaveis apos o lancamento.';
        END IF;
        NEW.divisor_aplicado := OLD.divisor_aplicado;
        NEW.valor_hora_aplicado := OLD.valor_hora_aplicado;
        NEW.salario_aplicado := OLD.salario_aplicado;
        RETURN NEW;
    END IF;

    IF NEW.divisor_aplicado IS NULL OR v_recalc THEN
        SELECT c.id, c.salario INTO v_cargo_id, v_salario
        FROM public.funcionarios f
        JOIN public.cargos c ON c.id = f.cargo_id
        WHERE f.id = NEW.funcionario_id;

        IF v_cargo_id IS NOT NULL THEN
            v_divisor := public.divisor_cargo_em_data(v_cargo_id, NEW.data_jornada);
            NEW.divisor_aplicado := v_divisor;
            NEW.salario_aplicado := COALESCE(v_salario, 0);
            NEW.valor_hora_aplicado := CASE WHEN COALESCE(v_divisor, 0) > 0
                THEN COALESCE(v_salario, 0) / v_divisor ELSE 0 END;
        END IF;
    END IF;
    RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS snapshot_jornada_calculo ON public.jornadas;
CREATE TRIGGER snapshot_jornada_calculo
BEFORE INSERT OR UPDATE ON public.jornadas
FOR EACH ROW EXECUTE FUNCTION public.snapshot_jornada();

NOTIFY pgrst, 'reload schema';