-- Dia em branco na escala: tabela marcadora + RPC + gatilho (prefixo zz_ roda por ultimo).

CREATE TABLE IF NOT EXISTS public.escalas_dias_em_branco (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    escala_operacional_id uuid NOT NULL
        REFERENCES public.escalas_operacionais (id) ON DELETE CASCADE,
    data_escala date NOT NULL,
    observacao text,
    user_id uuid DEFAULT auth.uid() REFERENCES auth.users (id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (escala_operacional_id, data_escala)
);

ALTER TABLE public.escalas_dias_em_branco ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS dias_brancos_allowed_sectors ON public.escalas_dias_em_branco;
CREATE POLICY dias_brancos_allowed_sectors ON public.escalas_dias_em_branco
    FOR ALL TO authenticated
    USING (public.current_user_sector() = ANY (ARRAY['Administração','Operacional','TI']))
    WITH CHECK (public.current_user_sector() = ANY (ARRAY['Administração','Operacional','TI']));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.escalas_dias_em_branco TO authenticated;

CREATE OR REPLACE FUNCTION public.aplicar_dia_em_branco(p_escala_operacional_id uuid, p_data date)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
    UPDATE public.escalas_trabalho
    SET escala_em_branco = true
    WHERE escala_operacional_id = p_escala_operacional_id
      AND data_escala = p_data;
END;
$function$;

GRANT EXECUTE ON FUNCTION public.aplicar_dia_em_branco(uuid, date) TO authenticated;

CREATE OR REPLACE FUNCTION public.aplicar_dia_em_branco_escala()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
    IF NEW.escala_operacional_id IS NOT NULL AND EXISTS (
        SELECT 1 FROM public.escalas_dias_em_branco d
        WHERE d.escala_operacional_id = NEW.escala_operacional_id
          AND d.data_escala = NEW.data_escala
    ) THEN
        NEW.escala_em_branco := true;
        NEW.motorista_substituto_id := NULL;
    END IF;
    RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS zz_aplicar_dia_em_branco_escala ON public.escalas_trabalho;
CREATE TRIGGER zz_aplicar_dia_em_branco_escala
BEFORE INSERT OR UPDATE OF escala_operacional_id, motorista_id, motorista_substituto_id, data_escala, escala_em_branco
ON public.escalas_trabalho FOR EACH ROW EXECUTE FUNCTION public.aplicar_dia_em_branco_escala();

NOTIFY pgrst, 'reload schema';