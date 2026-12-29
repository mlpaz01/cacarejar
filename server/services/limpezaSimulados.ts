/**
 * Remove o que o motor simulado gravou até jul/2026. Preserva decisões do cliente e resultados informados.
 *
 * - métricas de variantes "mock_" ou de variantes que já foram excluídas: apagadas
 * - variantes "mock_": voltam a "em_teste", sem vencedor, sem fatia de verba e sem referência
 * - pacotes "no_ar" só com variantes simuladas: voltam a "aprovado"
 * - avisos de "ovo de ouro": apagados, porque nenhum canal real existia até aqui
 * - envios "ext-...": viram "cancelado", com o motivo
 */
import { and, eq, inArray, isNull, like } from "drizzle-orm";
import { dispatchLogs, experiments, metricsTimeseries, notifications, variants } from "../../drizzle/schema";
import { SIMULATED_REF_PREFIX } from "../channels";

type Copia = { metricas: any[]; variantes: any[]; pacotes: any[]; avisos: any[]; envios: any[] };

const LOTE = 500;
function emLotes(ids: number[]): number[][] {
  const out: number[][] = [];
  for (let i = 0; i < ids.length; i += LOTE) out.push(ids.slice(i, i + LOTE));
  return out;
}

export async function limparSimulados(db: any, opts: { aplicar: boolean; antesDeAplicar?: (copia: Copia) => void | Promise<void> }) {
  return db.transaction(async (tx: any) => {
    // "_" é curinga no LIKE; escapado para casar só com o prefixo literal
    const variantes = await tx.select().from(variants).where(like(variants.externalRef, `${SIMULATED_REF_PREFIX.replace("_", "\\_")}%`));
    const varIds: number[] = variantes.map((v: any) => v.id);

    const metricas: any[] = [];
    for (const ids of emLotes(varIds)) {
      metricas.push(...(await tx.select().from(metricsTimeseries).where(inArray(metricsTimeseries.variantId, ids))));
    }

    // Só o motor simulado escrevia nesta tabela, então o que sobrou sem variante também é dele.
    const orfas = await tx.select({ m: metricsTimeseries }).from(metricsTimeseries)
      .leftJoin(variants, eq(variants.id, metricsTimeseries.variantId)).where(isNull(variants.id));
    metricas.push(...orfas.map((r: any) => r.m));

    const expIds: number[] = Array.from(new Set<number>(variantes.map((v: any) => v.experimentId)));
    const pacotes: any[] = [];
    for (const ids of emLotes(expIds)) {
      const noAr = await tx.select().from(experiments).where(and(inArray(experiments.id, ids), eq(experiments.status, "no_ar")));
      const todas = await tx.select().from(variants).where(inArray(variants.experimentId, ids));
      const comCanalReal = new Set(
        todas.filter((v: any) => v.externalRef && !v.externalRef.startsWith(SIMULATED_REF_PREFIX)).map((v: any) => v.experimentId)
      );
      pacotes.push(...noAr.filter((e: any) => !comCanalReal.has(e.id)));
    }

    const avisos = await tx.select().from(notifications).where(eq(notifications.type, "ovo_de_ouro"));
    const envios = await tx.select().from(dispatchLogs).where(and(like(dispatchLogs.externalId, "ext-%"), eq(dispatchLogs.status, "enviado")));

    const copia: Copia = { metricas, variantes, pacotes, avisos, envios };
    const contagem = {
      metricas: metricas.length, variantes: variantes.length, pacotes: pacotes.length, avisos: avisos.length, envios: envios.length,
    };
    if (!opts.aplicar) return { contagem, copia };

    // A cópia é gravada antes da primeira alteração. Se ela falhar, nada muda no banco.
    await opts.antesDeAplicar?.(copia);

    for (const ids of emLotes(metricas.map(m => m.id))) await tx.delete(metricsTimeseries).where(inArray(metricsTimeseries.id, ids));
    for (const ids of emLotes(varIds)) {
      await tx.update(variants).set({ status: "em_teste", isWinner: false, budgetSharePct: "0", externalRef: null }).where(inArray(variants.id, ids));
    }
    for (const ids of emLotes(pacotes.map(e => e.id))) await tx.update(experiments).set({ status: "aprovado" }).where(inArray(experiments.id, ids));
    for (const ids of emLotes(avisos.map((n: any) => n.id))) await tx.delete(notifications).where(inArray(notifications.id, ids));
    for (const ids of emLotes(envios.map((l: any) => l.id))) {
      await tx.update(dispatchLogs)
        .set({ status: "cancelado", externalId: null, executedAt: null, errorMessage: "Envio simulado: nada foi publicado neste canal." })
        .where(inArray(dispatchLogs.id, ids));
    }
    return { contagem, copia };
  });
}
