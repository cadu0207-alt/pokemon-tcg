-- 18/12/2026: conquistas de set completo e master set tinham título e descrição vazios
update public.achievements a set
  title = case a.category when 'master_set' then 'Master Set: ' || v.label else 'Set Completo: ' || v.label end,
  description = case a.category when 'master_set' then 'Marcou todas as versões de todas as cartas de ' || v.label || '.'
                                else 'Marcou todas as cartas de ' || v.label || ', em qualquer versão.' end
from (values
('me02','ME02(PFL) — Fogo Fantasmagórico'),
('me03','ME03(POR) — Equilíbrio Perfeito'),
('me04','ME04(CRI) — Caos Ascendente'),
('me05','ME05(PBL) — Escuridão Absoluta'),
('me06','ME06 — Reinado Delta'),
('meg','MEG(MEG) — Megaevolução'),
('mep','MEP(MEP) — Promos Mega Evolução'),
('sv1','SV1(SVI) — Escarlate e Violeta'),
('sv10','SV10(DRI) — Rivais Predestinados'),
('sv2','SV2(PAL) — Evoluções em Paldea'),
('sv3','SV3(OBF) — Obsidiana em Chamas'),
('sv3pt5','SV3.5(MEW) — 151'),
('sv4','SV4(PAR) — Fenda Paradoxal'),
('sv4pt5','SV4.5(PAF) — Destinos de Paldea'),
('sv5','SV5(TEF) — Forças Temporais'),
('sv6','SV6(TWM) — Máscaras do Crepúsculo'),
('sv6pt5','SV6.5(SFA) — Fábulas Nebulosas'),
('sv7','SV7(SCR) — Coroa Estelar'),
('sv8','SV8(SSP) — Fagulhas Impetuosas'),
('sv8pt5','SV8.5(PRE) — Evoluções Prismáticas'),
('sv9','SV9(JTG) — Amigos de Jornada')
) v(code, label)
where a.set_code = v.code and a.category in ('set_complete','master_set') and (a.title is null or a.description is null);

-- perfil_stats ganhou (via replace em pg_get_functiondef) as chaves:
--   'conquistas'  = todas as conquistas da pessoa (código, categoria, set, xp, título, descrição, data)
--   'conq_totais' = quantas conquistas existem por categoria
-- e profile_public passa essas duas adiante quando "conquistas" está liberado.
