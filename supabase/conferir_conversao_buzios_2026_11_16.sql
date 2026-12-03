-- Somente leitura. Executar no SQL Editor com acesso a public.audit_logs.
-- Compara o historico dos quatro registros com os valores atuais.
-- Ausencia de auditoria nao comprova ausencia de alteracao:
-- o evento pode ser anterior a instalacao do trigger de auditoria.
-- Nao deduzir quantidade de passageiros dividindo valores pela tarifa.
WITH alvos (id) AS (
    VALUES
        ('13cf1d38-ebf8-4d92-93ba-ac44711950e2'::uuid),
        ('654926f0-0836-43f0-8202-8a6633c050ec'::uuid),
        ('4d010764-f9c4-4f38-890c-d9ac6d9e4a05'::uuid),
        ('42e5159a-af48-4fa5-989c-b4c6b214eb8c'::uuid)
)
SELECT
    alvo.id AS lancamento_id,
    l.data_op AS data_atual,
    l.hora_inicio AS horario_atual,
    l.quantidade_motorista AS quantidade_motorista_atual,
    l.valor_garagem AS valor_garagem_atual,
    l.valor_total AS receita_atual,
    CASE WHEN a.id IS NULL THEN 'SEM HISTORICO DISPONIVEL'
         ELSE 'EVENTO REGISTRADO' END AS situacao_auditoria,
    a.id AS evento_id,
    a.occurred_at AS alterado_em,
    a.action AS acao,
    a.actor_name AS responsavel_registrado,
    a.old_data->>'data_op' AS data_antes,
    a.new_data->>'data_op' AS data_depois,
    a.old_data->>'quantidade_motorista' AS quantidade_motorista_antes,
    a.new_data->>'quantidade_motorista' AS quantidade_motorista_depois,
    a.old_data->>'valor_garagem' AS valor_garagem_antes,
    a.new_data->>'valor_garagem' AS valor_garagem_depois,
    a.old_data->>'valor_city' AS sit_antes,
    a.new_data->>'valor_city' AS sit_depois,
    a.old_data->>'valor_excesso' AS excesso_antes,
    a.new_data->>'valor_excesso' AS excesso_depois,
    a.old_data->>'valor_total' AS receita_antes,
    a.new_data->>'valor_total' AS receita_depois
FROM alvos alvo
LEFT JOIN public.lancamentos l ON l.id = alvo.id
LEFT JOIN public.audit_logs a
    ON a.entity = 'lancamentos'
   AND a.entity_id = alvo.id::text
ORDER BY l.hora_inicio NULLS LAST, alvo.id, a.occurred_at, a.id;
