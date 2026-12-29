/**
 * Limpa do banco o que o motor simulado gravou.
 *
 *   pnpm db:limpar-simulados              só conta, não altera nada
 *   pnpm db:limpar-simulados --aplicar    grava uma cópia em JSON e depois limpa
 *
 * Faça um backup do banco antes de usar --aplicar em produção.
 */
import "dotenv/config";
import fs from "fs";
import path from "path";
import { getDb } from "../db";
import { limparSimulados } from "../services/limpezaSimulados";

const ROTULOS: Record<string, string> = {
  metricas: "linhas de métrica inventada",
  variantes: "peças com anúncio de mentira",
  pacotes: 'pacotes marcados como "no ar"',
  avisos: 'avisos de "ovo de ouro"',
  envios: 'envios marcados como "enviado"',
};

async function main() {
  const db = await getDb();
  if (!db) throw new Error("Defina DATABASE_URL antes de rodar.");
  const aplicar = process.argv.includes("--aplicar");

  let arquivo = "";
  const { contagem } = await limparSimulados(db, {
    aplicar,
    antesDeAplicar: copia => {
      arquivo = path.resolve(`copia-simulados-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
      fs.writeFileSync(arquivo, JSON.stringify(copia, null, 2), { mode: 0o600 });
    },
  });

  console.log(aplicar ? "Limpeza feita:" : "Prévia, nada foi alterado:");
  for (const [chave, total] of Object.entries(contagem)) console.log(`  ${total} ${ROTULOS[chave] ?? chave}`);
  if (arquivo) console.log(`Cópia do que saiu: ${arquivo}`);
  if (!aplicar) console.log("Para limpar, rode de novo com --aplicar.");
  process.exit(0);
}

main().catch(e => {
  console.error("Nada foi alterado. Erro:", e?.message ?? e);
  process.exit(1);
});
