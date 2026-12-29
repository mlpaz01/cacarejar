import "dotenv/config";
import express from "express";
import { createServer } from "http";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { registerAuthRoutes } from "./oauth";
import { registerStorageProxy } from "./storageProxy";
import { appRouter } from "../routers";
import { createContext } from "./context";
import { serveStatic, setupVite } from "./vite";
import { ENV } from "./env";
import fs from "fs";
import path from "path";
import cron from "node-cron";

export const UPLOADS_DIR = path.join(process.cwd(), "uploads");

async function startServer() {
  const app = express();
  const server = createServer(app);

  app.use(express.json({ limit: "50mb" }));
  app.use(express.urlencoded({ limit: "50mb", extended: true }));

  // Garantir pasta de uploads e servir como estático
  if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  app.use("/uploads", express.static(UPLOADS_DIR));

  registerStorageProxy(app);
  registerAuthRoutes(app);

  // tRPC API
  app.use(
    "/api/trpc",
    createExpressMiddleware({ router: appRouter, createContext })
  );

  // Micro-ferramentas isca (públicas, sem login) — Sprint 5
  app.post("/api/ferramentas/legenda", async (req, res) => {
    try {
      const { gerarLegenda, rateLimited } = await import("../services/tools");
      const ip = (req.headers["x-forwarded-for"]?.toString().split(",")[0] || req.ip || "unknown").trim();
      if (await rateLimited(ip)) {
        res.status(429).json({ error: "Muitas geracoes seguidas. Tente novamente em alguns minutos." });
        return;
      }
      const out = await gerarLegenda({ tema: req.body?.tema, rede: req.body?.rede, tom: req.body?.tom });
      res.json(out);
    } catch {
      res.status(500).json({ error: "Erro ao gerar legenda." });
    }
  });

  app.post("/api/ferramentas/bio", async (req, res) => {
    try {
      const { analisarBio, rateLimited } = await import("../services/tools");
      const ip = (req.headers["x-forwarded-for"]?.toString().split(",")[0] || req.ip || "unknown").trim();
      if (await rateLimited(ip)) {
        res.status(429).json({ error: "Muitas analises seguidas. Tente novamente em alguns minutos." });
        return;
      }
      const out = await analisarBio({ bio: req.body?.bio, nicho: req.body?.nicho });
      res.json(out);
    } catch {
      res.status(500).json({ error: "Erro ao analisar bio." });
    }
  });

  app.get("/api/depoimentos", async (_req, res) => {
    try {
      const { listPublishedTestimonials } = await import("../db");
      const rows = await listPublishedTestimonials();
      res.json({
        items: rows.map(row => ({
          id: row.id,
          name: row.name,
          company: row.company,
          niche: row.niche,
          quote: row.quote,
          resultLabel: row.resultLabel,
          imageUrl: row.imageUrl,
        })),
      });
    } catch {
      res.status(500).json({ items: [] });
    }
  });

  // Webhook Asaas — confirma pagamento e credita a carteira (idempotente). Público (o Asaas chama).
  app.post("/api/asaas/webhook", async (req, res) => {
    try {
      const expected = process.env.ASAAS_WEBHOOK_TOKEN;
      const received = req.headers["asaas-access-token"];
      if (!expected || received !== expected) {
        res.status(401).json({ error: "unauthorized" });
        return;
      }
      const body: any = req.body || {};
      const ev: string | undefined = body.event;
      const pay: any = body.payment || {};
      const asaasId: string | undefined = pay.id;
      if (!asaasId) { res.json({ ok: true }); return; }

      const { getDb } = await import("../db");
      const { payments, subscriptions } = await import("../../drizzle/schema");
      const { eq } = await import("drizzle-orm");
      const credits = await import("../services/credits");
      const asaas = await import("../services/asaas");
      const subscriptionService = await import("../services/subscriptions");

      const db = await getDb();
      if (!db) { res.json({ ok: true }); return; }

      const paid = asaas.isPaidStatus(pay.status) || ev === "PAYMENT_CONFIRMED" || ev === "PAYMENT_RECEIVED";
      if (!paid) { res.json({ ok: true }); return; }

      const rows = await db.select().from(payments).where(eq(payments.externalId, asaasId)).limit(1);
      let row: any = rows[0];
      if (!row && pay.subscription) {
        const sub = await subscriptionService.getSubscriptionByExternalId(String(pay.subscription));
        const plan = subscriptionService.getSubscriptionPlan(sub?.planKey);
        if (sub && plan) {
          const ins = await db.insert(payments).values({
            organizationId: sub.organizationId,
            kind: "assinatura",
            provider: "asaas",
            amountCents: plan.cents,
            ccAmount: plan.cc,
            status: "pendente",
            externalId: asaasId,
            webhookRaw: body,
            paidAt: new Date(),
          });
          const paymentId = credits.insertIdOf(ins);
          row = { id: paymentId, organizationId: sub.organizationId, ccAmount: plan.cc, externalId: asaasId, status: "pendente" };
          const periodEnd = pay.dueDate ? new Date(pay.dueDate) : null;
          await db
            .update(subscriptions)
            .set({ status: "ativa", currentPeriodEnd: periodEnd && !Number.isNaN(periodEnd.getTime()) ? periodEnd : undefined })
            .where(eq(subscriptions.id, sub.id));
        }
      }
      if (!row || row.status === "pago") { res.json({ ok: true }); return; }

      await db.update(payments).set({ status: "pago", paidAt: new Date(), webhookRaw: body }).where(eq(payments.id, row.id));
      if ((row.ccAmount ?? 0) > 0) {
        await credits.credit(row.organizationId, row.ccAmount, "recarga", {
          ref: `payment:${row.id}`,
          description: `Recarga via PIX (Asaas) — ${row.ccAmount} CC`,
          idempotencyKey: `asaas:${asaasId}`,
        });
      }
      res.json({ ok: true });
    } catch {
      res.status(200).json({ ok: true }); // nunca devolve 500 ao Asaas (evita retry infinito)
    }
  });

  if (process.env.NODE_ENV === "development") {
    await setupVite(app, server);
  } else {
    serveStatic(app);
  }

  // Cron: revisão semi-automática (processa aprovações pendentes) a cada 2 min
  cron.schedule("*/2 * * * *", async () => {
    try {
      const approvals = await import("../services/approvals");
      await approvals.processPending();
    } catch (err) {
      console.error("[Cron] Review error:", err);
    }
  });

  // Cron: motor — só age quando houver canal com integração real (ver server/channels)
  cron.schedule("*/5 * * * *", async () => {
    try {
      const engine = await import("../services/engine");
      await engine.dispatchApproved();
      await engine.collectAllLive(7);
      await engine.reallocateAll();
    } catch (err) {
      console.error("[Cron] Engine error:", err);
    }
  });

  const port = ENV.port;
  server.listen(port, () => {
    console.log(`Server running on http://localhost:${port}/`);
  });
}

startServer().catch(console.error);
