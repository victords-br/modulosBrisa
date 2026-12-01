-- Restauração dos lançamentos do dia 19/11/2026 (linha 18)
--
-- Origem: os 4 registros foram apagados manualmente em 19/11/2026 19:12:35 pelo painel
-- do Supabase (a auditoria registrou "delete" sem usuário logado). Os valores abaixo foram
-- recuperados do campo old_data da tabela public.audit_logs, sem qualquer recálculo.
--
-- Restauração idêntica: mesmos ids, mesmos valores, mesmo created_at.
-- O único ajuste é a coluna Motorista, que ficou em modo quantidade (0) por não existir na
-- época; o valor em dinheiro permanece em valor_garagem, como estava.
--
-- Os horários conferem 1:1 com a grade da linha 18:
--   05:00-06:05 (IDA) | 06:10-08:55 (VOLTA) | 14:00-16:45 (IDA) | 16:50-18:50 (VOLTA)
--
-- valor_total NÃO é informado porque é coluna gerada (valor_city + valor_garagem + valor_excesso).

INSERT INTO public.lancamentos (
    id, user_id, setor_id, data_op, linha_id, escala_id, hora_inicio, hora_fim,
    valor_city, valor_garagem, valor_excesso,
    comum, escolar, pagantes, vt,
    quantidade_comum, quantidade_escolar, quantidade_pagantes, quantidade_vt,
    km_rodado, created_at
) VALUES
    ('9964823b-205e-4606-bd44-96879e4629a8', '5e929096-013b-4aeb-a6c6-342c72fd1bd9', 1, '2026-11-19', 18,
     'a26c5237-1b09-4dc8-ad97-ac062e4a8796', '05:00:00', '06:05:00',
     200.00, 10.00, 10.00,
     225.000, 45.000, 48.000, 45.000,
     50, 20, 10, 10,
     100.00, '2026-11-16T12:36:54.985351+00:00'),

    ('f890b345-d2d6-4381-ba37-dd225e1725c0', '5e929096-013b-4aeb-a6c6-342c72fd1bd9', 1, '2026-11-19', 18,
     'bcbb3063-590d-4574-9e5a-70b870b67cda', '06:10:00', '08:55:00',
     150.00, 5.00, 5.00,
     90.000, 22.500, 72.000, 54.000,
     20, 10, 15, 12,
     100.00, '2026-11-16T12:36:54.985351+00:00'),

    ('37d6f530-7267-48ea-8981-463216f2b97d', '5e929096-013b-4aeb-a6c6-342c72fd1bd9', 1, '2026-11-19', 18,
     'd32638f1-1a1b-4788-b2af-92b6c959fa10', '14:00:00', '16:45:00',
     160.00, 20.00, 8.00,
     67.500, 33.750, 33.600, 36.000,
     15, 15, 7, 8,
     100.00, '2026-11-16T12:36:54.985351+00:00'),

    ('3386ac67-fdad-40b7-9ed2-6728fa0789c7', '5e929096-013b-4aeb-a6c6-342c72fd1bd9', 1, '2026-11-19', 18,
     '8dccc821-7d64-4d01-88c1-5901931060f1', '16:50:00', '18:50:00',
     130.00, 24.00, 9.00,
     63.000, 27.000, 38.400, 58.500,
     14, 12, 8, 13,
     100.00, '2026-11-16T12:36:54.985351+00:00')
ON CONFLICT (id) DO NOTHING;

-- Conferência: devem aparecer 4 linhas e o total do dia deve ser 731.00
SELECT count(*) AS lancamentos,
       sum(valor_total) AS total_dia
FROM public.lancamentos
WHERE data_op = '2026-11-19' AND linha_id = 18;
