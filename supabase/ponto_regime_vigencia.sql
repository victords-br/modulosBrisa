-- Regime 5x2: vigencia de divisor por cargo + limite diario por data.

CREATE TABLE IF NOT EXISTS public.cargos_divisor_vigencia (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    cargo_id integer NOT NULL REFERENCES public.cargos (id) ON DELETE CASCADE,
    divisor integer NOT NULL CHECK (divisor > 0),
    data_inicio date NOT NULL,
    user_id uuid DEFAULT auth.uid() REFERENCES auth.users (id) ON DELETE SET NULL,
    created_at timestamptz DEFAULT now(),
    UNIQUE (cargo_id, data_inicio)
);

ALTER TABLE public.cargos_divisor_vigencia ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS cargos_divisor_vigencia_select ON public.cargos_divisor_vigencia;
CREATE POLICY cargos_divisor_vigencia_select ON public.cargos_divisor_vigencia
    FOR SELECT TO authenticated
    USING (public.current_user_sector() = ANY (ARRAY['Administração','Operacional','TI']));

DROP POLICY IF EXISTS cargos_divisor_vigencia_manage ON public.cargos_divisor_vigencia;
CREATE POLICY cargos_divisor_vigencia_manage ON public.cargos_divisor_vigencia
    FOR ALL TO authenticated
    USING (public.current_user_sector() = ANY (ARRAY['Administração','Operacional','TI']))
    WITH CHECK (public.current_user_sector() = ANY (ARRAY['Administração','Operacional','TI'])
                AND user_id = auth.uid());

GRANT SELECT, INSERT, UPDATE, DELETE ON public.cargos_divisor_vigencia TO authenticated;

CREATE OR REPLACE FUNCTION public.divisor_cargo_em_data(p_cargo_id integer, p_data date)
 RETURNS integer
 LANGUAGE sql
 STABLE
AS $function$
    SELECT COALESCE(
        (SELECT v.divisor FROM public.cargos_divisor_vigencia v
          WHERE v.cargo_id = p_cargo_id
            AND v.data_inicio <= COALESCE(p_data, CURRENT_DATE)
          ORDER BY v.data_inicio DESC
          LIMIT 1),
        (SELECT c.divisor FROM public.cargos c WHERE c.id = p_cargo_id)
    );
$function$;

CREATE OR REPLACE FUNCTION public.limite_jornada_por_data(p_data date)
 RETURNS integer
 LANGUAGE sql
 STABLE
AS $function$
    SELECT CASE
        WHEN p_data IS NULL THEN 440
        WHEN p_data < COALESCE((SELECT data_corte_regime FROM public.configuracao_jornada WHERE id = 1), DATE '2026-12-16')
            THEN COALESCE((SELECT minutos_jornada_padrao FROM public.configuracao_jornada WHERE id = 1), 440)
        ELSE COALESCE((SELECT minutos_jornada_nova FROM public.configuracao_jornada WHERE id = 1), 504)
    END;
$function$;

GRANT EXECUTE ON FUNCTION public.divisor_cargo_em_data(integer, date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.limite_jornada_por_data(date) TO authenticated;

NOTIFY pgrst, 'reload schema';