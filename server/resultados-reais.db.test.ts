/**
 * Etapa 1: nenhum número nasce sem origem real. Percurso completo com banco.
 *
 * Só roda com TEST_DATABASE_URL apontando para um banco cujo nome contenha "test".
 * Ex.: TEST_DATABASE_URL=mysql://user:senha@127.0.0.1:3306/cacarejar_test pnpm test
 */
import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import {
  creatives, dispatchLogs, experiments, metricsTimeseries, notifications, orgProfile, organizations, variants,
} from "../drizzle/schema";

const url = process.env.TEST_DATABASE_URL ?? "";
const dbName = url.split("/").pop()?.split("?")[0] ?? "";
const canRun = /test/i.test(dbName);

const PLANO = { produto: "Bolo caseiro", nicho: "confeitaria", redes: { instagram: "docedavila" } };

describe.skipIf(!canRun)("resultados reais (com banco)", () => {
  let db: any;
  let approvals: typeof import("./services/approvals");
  let engine: typeof import("./services/engine");
  let dbHelpers: typeof import("./db");

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    delete process.env.CACAREJAR_SIMULACAO;
    dbHelpers = await import("./db");
    approvals = await import("./services/approvals");
    engine = await import("./services/engine");
    db = await dbHelpers.getDb();
  });

  async function novaOrg() {
    const tag = `t${Date.now()}${Math.floor(Math.random() * 1e6)}`;
    const orgId = await dbHelpers.createOrganization({ name: tag, slug: tag, ownerId: 1 } as any);
    await db.insert(orgProfile).values({ organizationId: orgId, produto: PLANO.produto, nicho: PLANO.nicho, redes: PLANO.redes, planoJson: PLANO as any });
    return orgId;
  }

  async function novoPacote(orgId: number, qtd = 3) {
    const ids: number[] = [];
    for (let i = 0; i < qtd; i++) {
      const res: any = await db.insert(creatives).values({
        organizationId: orgId, userId: 1, briefing: `Peça ${i + 1}`, copy: `Encomenda até quinta ${i + 1}`, status: "rascunho",
        generationMeta: { contextKey: "instagram:docedavila" },
      });
      ids.push(res[0].insertId);
    }
    const { experimentId } = await approvals.sendToApproval({ orgId, userId: 1, creativeIds: ids });
    const vs = await db.select().from(variants).where(eq(variants.experimentId, experimentId));
    return { experimentId, variantIds: vs.map((v: any) => v.id) };
  }

  it("aprovar um pacote não cria anúncio, métrica nem vencedor", async () => {
    const orgId = await novaOrg();
    const { experimentId, variantIds } = await novoPacote(orgId);
    await approvals.clientApprove({ orgId, userId: 1, experimentId, variantIds });

    // o que as rotinas automáticas fazem depois
    await engine.dispatchApproved();
    await engine.collectAllLive(7);
    await engine.reallocateAll();

    const [exp] = await db.select().from(experiments).where(eq(experiments.id, experimentId));
    const vs = await db.select().from(variants).where(eq(variants.experimentId, experimentId));
    const series = await db.select().from(metricsTimeseries).where(eq(metricsTimeseries.organizationId, orgId));
    const avisos = await db.select().from(notifications).where(eq(notifications.organizationId, orgId));

    expect(exp.status).toBe("aprovado");
    expect(series).toHaveLength(0);
    expect(vs.every((v: any) => !v.externalRef && !v.isWinner && v.status === "em_teste")).toBe(true);
    expect(avisos.some((n: any) => n.type === "ovo_de_ouro")).toBe(false);
    expect(avisos.map((n: any) => n.body).join(" ")).not.toMatch(/no ar|investimento/i);

    const painel = await engine.dashboard(orgId);
    expect(painel?.kpis).toMatchObject({ conversions: 0, revenue: 0, spend: 0, goldenEggs: 0, activeExperiments: 0 });
    expect(painel?.winner).toBeNull();
  });

  it("a revisão só registra a checagem que de fato aconteceu", async () => {
    const { reviewChecks, approvals: tabela } = await import("../drizzle/schema");
    const orgId = await novaOrg();
    const { experimentId, variantIds } = await novoPacote(orgId, 1);
    const { approvalId } = await approvals.clientApprove({ orgId, userId: 1, experimentId, variantIds });
    const checks = await db.select().from(reviewChecks).where(eq(reviewChecks.approvalId, approvalId));
    expect(checks.map((c: any) => c.reviewer)).toEqual(["conformidade"]);
    const [ap] = await db.select().from(tabela).where(eq(tabela.id, approvalId));
    expect(ap.reviewStatus).toBe("aprovado");
  });

  it("publicar sem informar número não conta como medido, e editar um campo não apaga os outros", async () => {
    const diagnosis = await import("./services/diagnosis");
    const orgId = await novaOrg();

    // clique em "Publicado" com o link e nenhum número: a tela manda os campos vazios como undefined
    const vazio = { alcance: undefined, cliques: undefined, leads: undefined, vendas: undefined, observacoes: undefined };
    let plano = await diagnosis.updateSevenDayPlanItem(orgId, 0, { status: "publicado", publicadoUrl: "https://instagram.com/p/abc", resultado: vazio });
    expect(plano.plano7Dias?.[0].status).toBe("publicado");
    expect(plano.plano7Dias?.[0].resultado).toBeUndefined();

    await diagnosis.updateSevenDayPlanItem(orgId, 0, { status: "medir", publicadoUrl: undefined, resultado: { ...vazio, alcance: 120 } });
    plano = await diagnosis.updateSevenDayPlanItem(orgId, 0, { resultado: { ...vazio, leads: 0 } });
    const item = (await diagnosis.getPlan(orgId))?.plano7Dias?.[0];
    expect(item?.publicadoUrl).toBe("https://instagram.com/p/abc");
    expect(item?.resultado).toMatchObject({ alcance: 120, leads: 0, origem: "cliente" });
    expect(item?.resultado?.registradoEm).toBeGreaterThan(Date.now() - 60_000);
  });

  describe("dados simulados que já estavam gravados", () => {
    let orgId = 0, experimentId = 0, variantIds: number[] = [], recusada = 0;

    beforeAll(async () => {
      orgId = await novaOrg();
      const p = await novoPacote(orgId, 4);
      experimentId = p.experimentId;
      recusada = p.variantIds[3];
      variantIds = p.variantIds.slice(0, 3);
      // o cliente desmarcou a quarta peça: isso é decisão real e precisa continuar gravado
      await db.update(variants).set({ status: "perdeu" }).where(eq(variants.id, recusada));
      await db.update(experiments).set({ status: "no_ar" }).where(eq(experiments.id, experimentId));
      for (let i = 0; i < variantIds.length; i++) {
        await db.update(variants).set({ externalRef: `mock_ad_${1000 + i}`, budgetSharePct: "33.33", isWinner: i === 0, status: i === 0 ? "ovo_de_ouro" : "em_teste" }).where(eq(variants.id, variantIds[i]));
        await db.insert(metricsTimeseries).values({ organizationId: orgId, variantId: variantIds[i], date: "2026-07-20", impressions: 1000, clicks: 40, leads: 12, conversions: 15, spendCents: 5000, revenueCents: 445500 });
      }
      // peça já excluída pelo cliente, com métrica inventada que ficou para trás
      await db.insert(metricsTimeseries).values({ organizationId: orgId, variantId: 999999, date: "2026-07-20", conversions: 9, revenueCents: 267300 });
      await db.insert(notifications).values([
        { organizationId: orgId, type: "ovo_de_ouro", title: "Encontramos um ovo de ouro! 🥚", body: "..." },
        { organizationId: orgId, type: "saldo_baixo", title: "Saldo baixo de creditos", body: "..." },
      ]);
      await db.insert(dispatchLogs).values([
        { organizationId: orgId, campaignId: 1, channel: "instagram", scheduledAt: new Date(), executedAt: new Date(), status: "enviado", externalId: "ext-1753500000000-instagram", payload: { triggeredBy: "node-cron" } },
        { organizationId: orgId, campaignId: 1, channel: "instagram", scheduledAt: new Date(), status: "agendado" },
      ]);
    });

    it("não aparecem no painel nem no histórico, mesmo antes da limpeza", async () => {
      const painel = await engine.dashboard(orgId);
      expect(painel?.kpis).toMatchObject({ conversions: 0, revenue: 0, goldenEggs: 0, activeExperiments: 0 });
      expect(painel?.winner).toBeNull();
      const logs = await dbHelpers.getDispatchLogsByOrg(orgId);
      expect(logs.map((l: any) => l.status)).toEqual(["agendado"]);
    });

    it("a limpeza primeiro só conta, e depois remove o falso e preserva o real", async () => {
      const { limparSimulados } = await import("./services/limpezaSimulados");
      const previa = await limparSimulados(db, { aplicar: false });
      expect(previa.contagem.metricas).toBeGreaterThanOrEqual(4);
      expect(await db.select().from(metricsTimeseries).where(eq(metricsTimeseries.organizationId, orgId))).toHaveLength(4);

      const feito = await limparSimulados(db, { aplicar: true });
      expect(feito.copia.metricas.length).toBe(feito.contagem.metricas);

      expect(await db.select().from(metricsTimeseries).where(eq(metricsTimeseries.organizationId, orgId))).toHaveLength(0);
      const vs = await db.select().from(variants).where(eq(variants.experimentId, experimentId));
      const limpas = vs.filter((v: any) => v.id !== recusada);
      expect(limpas.every((v: any) => v.status === "em_teste" && !v.isWinner && v.externalRef === null)).toBe(true);
      expect(vs.find((v: any) => v.id === recusada).status).toBe("perdeu");
      const [exp] = await db.select().from(experiments).where(eq(experiments.id, experimentId));
      expect(exp.status).toBe("aprovado");
      const avisos = await db.select().from(notifications).where(eq(notifications.organizationId, orgId));
      expect(avisos.map((n: any) => n.type)).toEqual(["saldo_baixo"]);
      const [envio] = await db.select().from(dispatchLogs).where(and(eq(dispatchLogs.organizationId, orgId), eq(dispatchLogs.status, "cancelado")));
      expect(envio.externalId).toBeNull();

      const denovo = await limparSimulados(db, { aplicar: false });
      expect(Object.values(denovo.contagem).every(n => n === 0)).toBe(true);
    });
  });
});
