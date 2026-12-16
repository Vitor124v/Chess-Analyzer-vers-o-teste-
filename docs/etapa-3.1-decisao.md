# Etapa 3.1 — Decisão registrada ANTES da validação

Data: 2026-11-14 (aprovada pelo usuário após revisão de `docs/etapa-3.1.md`).
- Configuração fixa: **política P2** (P1 + lances de classe-base imprecisão), **Dv = 22**, verificador = Stockfish 19 completo, thread única, memória a frio.
- Critérios: G5.1–G5.4 exatamente como em `docs/etapa-3-plano.md` e `docs/etapa-3.1-protocolo.md` (sha256 do protocolo `98c9c7e3…8512e7`).
- Validação: Byrne x Fischer e Kasparov x Topalov, **uma única execução**, sem reajuste de Dv, política ou limiares.
- Resultados da validação são apresentados como estão, mesmo se algum critério falhar. A concordância com o completo d24 é
  concordância com um cálculo, não prova de verdade do xadrez.
- Aviso prévio (matemático, não resultado): o treino concentrou os 6 trocas erro↔não-erro do padrão; se a validação tiver 0, o
  limite de G5.3 (≤ 60% de 0) é 0 e qualquer troca introduzida o reprova. Isto vem dos critérios aprovados e não será alterado.
