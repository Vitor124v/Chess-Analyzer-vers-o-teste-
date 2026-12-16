# Auditoria 4.2-A — validação cruzada chess.js × python-chess

Gerado por `tools/crosscheck.py` (sem data/hora; reexecutar no mesmo ambiente reproduz estes bytes).

| Item | Valor |
|---|---|
| chess.js | 1.4.0 |
| python-chess | 1.11.2 |
| Python / Node / SO | 3.13.18 / v22.23.4 / Linux 6.18.44-fc-v726 |
| Chave comparada | 4 primeiros campos do FEN (peças, vez, roques, en passant somente se legal) |
| **Linhas da base comparadas** | **3865**, divergências: **0** |
| Partidas reais (treino 4.0 + 5 de `bench/games`; holdout **não** usado) | 85 partidas, **6658** posições, divergências: **0** |
| Casos de borda | 25 (12 de en passant, 12 de roque), divergências inesperadas: **0** |
| Mesma disposição de peças, direito diferente → chaves diferentes | sim, nas duas bibliotecas |
| Divergência **conhecida e documentada** (fora do escopo) | `in01_roque_declarado_sem_torre_h`: chess.js `r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K1N1 w KQkq -` × python-chess `r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K1N1 w Qkq -` |
| Resultado | **APROVADO** |

A divergência conhecida é um FEN **incoerente** (direito de roque declarado sem a torre); não ocorre em posições
alcançadas por jogo legal (0 divergências acima). Consequência de projeto: a chave só é válida para FEN produzido pelo
chess.js em jogo legal a partir da posição inicial; FEN externo/arbitrário não é normalizado.

Limites desta validação (declarados): as sequências SAN das partidas são extraídas pelo lado JS e reproduzidas pelas duas
bibliotecas; as 3.865 linhas são relidas dos TSV por cada lado. Concordância entre duas bibliotecas indica ausência de erro
de implementação **comum**, não prova de que os nomes/ECO da base estejam corretos.
