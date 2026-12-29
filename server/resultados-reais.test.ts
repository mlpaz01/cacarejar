import { afterEach, describe, expect, it, vi } from "vitest";
import { getProvider, hasLiveChannel, isCountableRef, simulationAllowed } from "./channels";
import { buildOrganicEngine, enhancePlanV2, withoutInventedNumbers } from "./services/diagnosis";
import type { CacaPlan } from "./services/diagnosis";

const planoBase = { produto: "Bolo caseiro", nicho: "confeitaria", sumarioExecutivo: "Confeitaria de bairro." } as unknown as CacaPlan;

describe("nenhum número sem origem real", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("sem integração real, não há canal para publicar nem medir", () => {
    vi.stubEnv("CACAREJAR_SIMULACAO", "");
    expect(getProvider("meta")).toBeNull();
    expect(hasLiveChannel()).toBe(false);
    expect(isCountableRef("mock_ad_1001")).toBe(false);
    expect(isCountableRef("120210000000")).toBe(true);
    expect(isCountableRef(null)).toBe(false);
  });

  it("a simulação nunca liga em produção, mesmo com a variável definida", () => {
    vi.stubEnv("CACAREJAR_SIMULACAO", "1");
    vi.stubEnv("NODE_ENV", "production");
    expect(simulationAllowed()).toBe(false);
    expect(getProvider("meta")).toBeNull();

    vi.stubEnv("NODE_ENV", "development");
    expect(getProvider("meta")?.channel).toBe("mock");
  });

  it("a nota orgânica parte de zero e é a soma dos itens atendidos", () => {
    const nada = buildOrganicEngine({ produto: "x" });
    expect(nada?.score).toBe(0);
    const comCta = buildOrganicEngine({ produto: "x", sumarioExecutivo: "Chame no direct" });
    expect(comCta?.scoreBreakdown?.filter(i => i.valor > 0).map(i => i.nome)).toEqual(["CTA"]);
    expect(comCta?.score).toBe(Math.round((15 / 65) * 100));
  });

  it("diagnóstico novo não nasce com notas nem com check-in futuro", () => {
    const snaps = enhancePlanV2(planoBase).acompanhamento?.snapshots ?? [];
    expect(snaps).toHaveLength(1);
    expect(snaps[0].scores).toEqual([]);
  });

  it("limpa planos antigos na leitura e preserva o que o cliente registrou", () => {
    const antigo = {
      ...enhancePlanV2(planoBase),
      plano7Dias: [
        { dia: "Dia 1", resultado: { registradoEm: 1 } },
        { dia: "Dia 2", resultado: { registradoEm: 2, leads: 0 } },
        { dia: "Dia 3", resultado: { registradoEm: 3, observacoes: "2 pessoas chamaram" } },
      ],
      acompanhamento: {
        snapshots: [
          { label: "Diagnostico Semana 0", resumo: "Foto inicial", scores: [{ nome: "Clareza de posicionamento", valor: 62 }] },
          { label: "Check-in Semana 2", resumo: "Sera preenchido quando houver execucao", scores: [] },
          { label: "Check-in 12/07", resumo: "Vendi 3 bolos pelo direct", scores: [{ nome: "Base de autoridade", valor: 51 }] },
        ],
      },
    } as unknown as CacaPlan;
    const limpo = withoutInventedNumbers(antigo);
    expect(limpo.acompanhamento?.snapshots.map(s => s.label)).toEqual(["Diagnostico Semana 0", "Check-in 12/07"]);
    expect(limpo.acompanhamento?.snapshots.flatMap(s => s.scores)).toEqual([]);
    expect(limpo.acompanhamento?.snapshots[1].resumo).toBe("Vendi 3 bolos pelo direct");
    expect(limpo.plano7Dias?.map(i => !!i.resultado)).toEqual([false, true, true]);
  });
});
