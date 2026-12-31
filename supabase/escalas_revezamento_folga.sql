-- Revezamento de folgas entre escalas.
-- Cada escala indica, por dia da semana, uma ESCALA substituta.
-- A folga e coberta pelo TITULAR da escala substituta; a escala substituta
-- fica EM BRANCO no dia (a substituicao vence) e a tela exibe o aviso.
-- Execute depois de escalas_substituto_fixo.sql e escala_folga_5x2.sql.

CREATE TABLE IF NOT EXISTS public.escalas_revezamento_folga (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    escala_operacional_id uuid NOT NULL REFERENCES public.escalas_operacionais (id) ON DELETE CASCADE,
    dia_semana smallint NOT NULL CHECK (dia_semana BETWEEN 0 AND 6),
    escala_substituta_id uuid NOT NULL REFERENCES public.escalas_operacionais (id) ON DELETE CASCADE,
    user_id uuid DEFAULT auth.uid() REFERENCES auth.users (id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (escala_operacional_id, dia_semana),
    CONSTRAINT escala_revezamento_nao_self CHECK (escala_substituta_id <> escala_operacional_id)
);

ALTER TABLE public.escalas_revezamento_folga ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS escala_revezamento_select ON public.escalas_revezamento_folga;
CREATE POLICY escala_revezamento_select ON public.escalas_revezamento_folga
    FOR SELECT TO authenticated
    USING (public.current_user_sector() = ANY (ARRAY['Administração','Operacional','TI']));

DROP POLICY IF EXISTS escala_revezamento_manage ON public.escalas_revezamento_folga;
CREATE POLICY escala_revezamento_manage ON public.escalas_revezamento_folga
    FOR ALL TO authenticated
    USING (public.current_user_sector() = ANY (ARRAY['Administração','Operacional','TI']))
    WITH CHECK (public.current_user_sector() = ANY (ARRAY['Administração','Operacional','TI']));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.escalas_revezamento_folga TO authenticated;

-- Titular da escala substituta que cobre a folga na data (por dia da semana).
CREATE OR REPLACE FUNCTION public.escala_substituto_revezamento(p_escala_id uuid, p_data date)
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
    SELECT src.motorista_titular_id
    FROM public.escalas_revezamento_folga r
    JOIN public.escalas_operacionais src ON src.id = r.escala_substituta_id
    WHERE r.escala_operacional_id = p_escala_id
      AND r.dia_semana = EXTRACT(DOW FROM p_data)::int
    LIMIT 1;
$function$;

-- True quando a escala perde o titular no dia porque ele foi cobrir outra escala.
CREATE OR REPLACE FUNCTION public.escala_dia_revezamento_doada(p_escala_id uuid, p_data date)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
    SELECT EXISTS (
        SELECT 1
        FROM public.escalas_revezamento_folga r
        WHERE r.escala_substituta_id = p_escala_id
          AND r.dia_semana = EXTRACT(DOW FROM p_data)::int
          AND public.escala_operacional_dia_eh_folga(r.escala_operacional_id, p_data)
    );
$function$;

GRANT EXECUTE ON FUNCTION public.escala_substituto_revezamento(uuid, date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.escala_dia_revezamento_doada(uuid, date) TO authenticated;

NOTIFY pgrst, 'reload schema';