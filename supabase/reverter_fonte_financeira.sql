-- OPCIONAL: executar SOMENTE para desativar a fonte unica.
-- Remove apenas as cinco funcoes novas; nao altera registros nem as RPCs anteriores.
-- Apos executar, recarregue as duas telas. Elas usarao as consultas anteriores
-- com um aviso de que os totais podem divergir. Nao ha DROP CASCADE.
BEGIN;
DROP FUNCTION IF EXISTS public.consultar_lancamentos_consolidados(integer, date, date);
DROP FUNCTION IF EXISTS public.obter_indicadores_consolidados(date, date);
DROP FUNCTION IF EXISTS public.financeiro_relatorio_v1(date, date, integer, boolean);
DROP FUNCTION IF EXISTS public.financeiro_registro_operacional_v1(jsonb);
DROP FUNCTION IF EXISTS public.financeiro_base_v1(date, date, integer);
NOTIFY pgrst, 'reload schema';
COMMIT;
