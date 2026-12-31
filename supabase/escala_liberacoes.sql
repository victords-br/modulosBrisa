
-- Liberacao de escalas por data (botao "Liberar escalas").

CREATE TABLE IF NOT EXISTS public.escala_liberacoes (
    data_escala date PRIMARY KEY,
    liberado_em timestamptz NOT NULL DEFAULT now(),
    user_id uuid DEFAULT auth.uid() REFERENCES auth.users (id) ON DELETE SET NULL
);

ALTER TABLE public.escala_liberacoes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS escala_liberacoes_select_allowed ON public.escala_liberacoes;
CREATE POLICY escala_liberacoes_select_allowed ON public.escala_liberacoes
    FOR SELECT TO authenticated
    USING (public.current_user_sector() = ANY (ARRAY['Administração','Operacional','TI']));

GRANT SELECT ON public.escala_liberacoes TO authenticated;

CREATE OR REPLACE FUNCTION public.escala_data_liberada(p_data date)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
    SELECT p_data IS NOT NULL
       AND (
            p_data < CURRENT_DATE
            OR EXISTS (SELECT 1 FROM public.escala_liberacoes l WHERE l.data_escala = p_data)
       );
$function$;

CREATE OR REPLACE FUNCTION public.liberar_escala_data(p_data date)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
    IF public.current_user_sector() NOT IN ('Administração', 'Operacional', 'TI') THEN
        RAISE EXCEPTION 'Seu setor nao pode liberar escalas.' USING ERRCODE = '42501';
    END IF;
    IF p_data IS NULL THEN
        RAISE EXCEPTION 'Informe a data a liberar.' USING ERRCODE = '22023';
    END IF;
    INSERT INTO public.escala_liberacoes (data_escala, user_id)
    VALUES (p_data, auth.uid())
    ON CONFLICT (data_escala) DO UPDATE SET liberado_em = now(), user_id = excluded.user_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.revogar_escala_data(p_data date)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
    IF public.current_user_sector() NOT IN ('Administração', 'Operacional', 'TI') THEN
        RAISE EXCEPTION 'Seu setor nao pode revogar escalas.' USING ERRCODE = '42501';
    END IF;
    DELETE FROM public.escala_liberacoes WHERE data_escala = p_data;
END;
$function$;

GRANT EXECUTE ON FUNCTION public.escala_data_liberada(date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.liberar_escala_data(date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.revogar_escala_data(date) TO authenticated;

NOTIFY pgrst, 'reload schema';