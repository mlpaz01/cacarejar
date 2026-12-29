import { AppLayout } from "@/components/AppLayout";
import { OriginNote, campaignMetricsOriginText, resultOriginText } from "@/components/ResultOrigin";
import { JourneyNextAction } from "@/components/JourneyNextAction";
import { ChannelBadge } from "@/components/ui/ChannelBadge";
import { trpc } from "@/lib/trpc";
import { useState, useMemo } from "react";
import { subDays, format } from "date-fns";
import { ptBR } from "date-fns/locale";
import {
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
  PieChart,
  Pie,
  Cell,
} from "recharts";
import {
  BarChart3,
  TrendingUp,
  MousePointerClick,
  Eye,
  ShoppingCart,
  DollarSign,
  RefreshCcw,
  ArrowRight,
  Copy,
  Loader2,
} from "lucide-react";
import { MetricCard } from "@/components/ui/MetricCard";
import { Link, useLocation } from "wouter";
import { toast } from "sonner";

const CHANNEL_COLORS: Record<string, string> = {
  linkedin: "oklch(0.62 0.22 240)",
  tiktok: "oklch(0.68 0.20 340)",
  instagram: "oklch(0.62 0.22 300)",
  google: "oklch(0.72 0.18 60)",
};

const PERIOD_OPTIONS = [
  { label: "7 dias", days: 7 },
  { label: "14 dias", days: 14 },
  { label: "30 dias", days: 30 },
  { label: "90 dias", days: 90 },
];

function formatNumber(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return n.toString();
}

function formatCurrency(n: number): string {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
    maximumFractionDigits: 0,
  }).format(n);
}

const CustomTooltip = ({ active, payload, label }: any) => {
  if (!active || !payload?.length) return null;
  return (
    <div className="glass rounded-lg p-3 text-xs space-y-1.5 min-w-[160px]">
      <p className="text-muted-foreground font-medium">{label}</p>
      {payload.map((p: any) => (
        <div key={p.name} className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-1.5">
            <span
              className="w-2 h-2 rounded-full"
              style={{ background: p.color }}
            />
            <span className="text-muted-foreground">{p.name}</span>
          </div>
          <span className="font-semibold text-foreground">
            {typeof p.value === "number" ? formatNumber(p.value) : p.value}
          </span>
        </div>
      ))}
    </div>
  );
};

function MiniOrganic({
  label,
  value,
}: {
  label: string;
  value: string | number;
}) {
  return (
    <div className="rounded-2xl border border-[#e6ebf3] bg-[#fbfcff] p-3">
      <p className="text-[10px] font-black text-[#61708a] uppercase tracking-wide">
        {label}
      </p>
      <p className="text-xl font-black text-[#071b44] mt-1">{value}</p>
    </div>
  );
}

export default function Metricas() {
  const [, navigate] = useLocation();
  const [period, setPeriod] = useState(30);
  const [selectedCampaign, setSelectedCampaign] = useState<
    number | undefined
  >();

  // Fixo por periodo: recalcular a cada render trocava a consulta e a tela nunca saia do carregamento.
  const { from, to } = useMemo(() => {
    const now = new Date();
    return { from: subDays(now, period).toISOString(), to: now.toISOString() };
  }, [period]);

  const { data: allMetrics, isLoading } = trpc.metrics.all.useQuery({
    from,
    to,
  });
  const { data: campaigns } = trpc.campaigns.list.useQuery();
  const { data: diagnosis } = trpc.diagnosis.get.useQuery();
  const { data: campaignMetrics } = trpc.metrics.byCampaign.useQuery(
    { campaignId: selectedCampaign!, from, to },
    { enabled: !!selectedCampaign }
  );
  const duplicateCreative = trpc.studio.duplicateCreative.useMutation({
    onSuccess: (data: any) => {
      toast.success("Variacao criada a partir do vencedor.");
      navigate(
        `/criativos/${data.id}?returnTo=${encodeURIComponent("/metricas")}&closeOnSave=1`
      );
    },
    onError: e => toast.error(e.message || "Erro ao criar variacao"),
  });

  // Aggregate totals
  const totals = useMemo(() => {
    const data = allMetrics ?? [];
    return {
      impressions: data.reduce((s, m) => s + (m.impressions ?? 0), 0),
      clicks: data.reduce((s, m) => s + (m.clicks ?? 0), 0),
      conversions: data.reduce((s, m) => s + (m.conversions ?? 0), 0),
      spend: data.reduce((s, m) => s + parseFloat(String(m.spend ?? 0)), 0),
      revenue: data.reduce((s, m) => s + parseFloat(String(m.revenue ?? 0)), 0),
    };
  }, [allMetrics]);

  // Chart data by day
  const dailyData = useMemo(() => {
    const days: Record<
      string,
      { date: string; Impressões: number; Cliques: number; Conversões: number }
    > = {};
    for (let i = period - 1; i >= 0; i--) {
      const d = format(subDays(new Date(), i), "dd/MM", { locale: ptBR });
      days[d] = { date: d, Impressões: 0, Cliques: 0, Conversões: 0 };
    }
    for (const m of allMetrics ?? []) {
      const d = format(new Date(m.date), "dd/MM", { locale: ptBR });
      if (days[d]) {
        days[d].Impressões += m.impressions ?? 0;
        days[d].Cliques += m.clicks ?? 0;
        days[d].Conversões += m.conversions ?? 0;
      }
    }
    return Object.values(days);
  }, [allMetrics, period]);

  // By channel
  const channelData = useMemo(() => {
    const map: Record<
      string,
      {
        channel: string;
        Impressões: number;
        Cliques: number;
        Conversões: number;
        Investimento: number;
      }
    > = {};
    for (const m of allMetrics ?? []) {
      if (!map[m.channel]) {
        map[m.channel] = {
          channel: m.channel,
          Impressões: 0,
          Cliques: 0,
          Conversões: 0,
          Investimento: 0,
        };
      }
      map[m.channel].Impressões += m.impressions ?? 0;
      map[m.channel].Cliques += m.clicks ?? 0;
      map[m.channel].Conversões += m.conversions ?? 0;
      map[m.channel].Investimento += parseFloat(String(m.spend ?? 0));
    }
    return Object.values(map);
  }, [allMetrics]);

  // Pie data
  const pieData = channelData.map(d => ({
    name: d.channel,
    value: d.Impressões,
  }));

  const roi =
    totals.spend > 0
      ? ((totals.revenue - totals.spend) / totals.spend) * 100
      : 0;
  const ctr =
    totals.impressions > 0 ? (totals.clicks / totals.impressions) * 100 : 0;
  const cpl = totals.conversions > 0 ? totals.spend / totals.conversions : 0;
  const planItems = (((diagnosis as any)?.plano7Dias ?? []) as any[]).map(
    (item, index) => ({ ...item, index, status: item.status || "ideia" })
  );
  const publishedItems = planItems.filter((item: any) =>
    ["publicado", "medir"].includes(item.status)
  );
  const organicItems = planItems.filter(
    (item: any) => item.resultado
  );
  const organicScore = (x: any) => {
    const r = x.resultado ?? {};
    return (
      Number(r.salvamentos ?? 0) * 6 +
      Number(r.cliques ?? 0) * 3 +
      Number(r.leads ?? 0) * 12 +
      Number(r.vendas ?? 0) * 30 +
      Number(r.receita ?? 0) / 10
    );
  };
  const organicTotals = organicItems.reduce(
    (acc: any, item: any) => {
      const r = item.resultado ?? {};
      acc.alcance += Number(r.alcance ?? 0);
      acc.salvamentos += Number(r.salvamentos ?? 0);
      acc.cliques += Number(r.cliques ?? 0);
      acc.leads += Number(r.leads ?? 0);
      acc.vendas += Number(r.vendas ?? 0);
      acc.receita += Number(r.receita ?? 0);
      return acc;
    },
    { alcance: 0, salvamentos: 0, cliques: 0, leads: 0, vendas: 0, receita: 0 }
  );
  const organicRanking = [...organicItems]
    .sort((a: any, b: any) => organicScore(b) - organicScore(a))
    .slice(0, 5);
  const bestOrganic = organicRanking[0];
  const organicDecision =
    bestOrganic?.resultado?.vendas || bestOrganic?.resultado?.leads
      ? "Transformar o melhor post em campanha assistida."
      : bestOrganic?.resultado?.salvamentos || bestOrganic?.resultado?.cliques
        ? "Criar nova versao do melhor gancho antes de investir."
        : "Publicar mais itens antes de escolher um vencedor.";
  const cycleStage = !publishedItems.length && !organicItems.length
    ? {
        label: "Sem dados reais",
        title: "Ainda e hora de publicar",
        text: "A semana ainda nao tem post publicado ou medido. Va para Publicacao, execute um item e registre o primeiro sinal.",
        tone: "warn",
      }
    : publishedItems.length && !organicItems.length
      ? {
          label: "Aguardando numeros",
          title: "Ja publicou, falta medir",
          text: "Cole alcance, cliques, leads ou vendas nos posts publicados para separar gosto pessoal de resultado real.",
          tone: "light",
        }
      : bestOrganic?.resultado?.leads || bestOrganic?.resultado?.vendas
        ? {
            label: "Sinal forte",
            title: "Existe vencedor para escalar",
            text: "Ha sinal de conversao. Transforme o melhor post em campanha pequena e acompanhe CPL antes de aumentar verba.",
            tone: "success",
          }
        : {
            label: "Sinal inicial",
            title: "Existe aprendizado para repetir",
            text: "O ciclo ja ensinou algo. Repita o melhor gancho, ajuste a oferta e rode o check-in antes da proxima semana.",
            tone: "dark",
          };
  const leitura =
    totals.impressions === 0
      ? "Ainda nao ha volume suficiente. Publique pela etapa Publicacao, registre os primeiros numeros e volte para medir a primeira leitura."
      : ctr < 0.8
        ? "O alcance existe, mas o gancho ainda não está puxando clique. Priorize teste de promessa, primeira frase e imagem."
        : totals.conversions === 0
          ? "Os criativos chamam atenção, mas a conversão ainda não apareceu. Revise oferta, página e CTA."
          : "Já existe sinal de conversão. A próxima decisão é proteger o vencedor e reduzir verba dos criativos fracos.";

  const hasAnyResult = totals.impressions > 0 || organicItems.length > 0;
  const metricsNextAction = hasAnyResult
    ? {
        title: "Proxima acao: transformar numero em aprendizado",
        text: "Use a leitura de performance para decidir o que repetir, ajustar ou abandonar no proximo ciclo.",
        label: "Abrir Aprendizado",
        onClick: () => navigate("/recalibracao"),
      }
    : {
        title: "Proxima acao: publicar e registrar os primeiros dados",
        text: "Ainda falta resultado real. Publique pela etapa Publicacao, registre os numeros e volte para medir.",
        label: "Abrir Publicacao",
        onClick: () => navigate("/integracoes"),
      };
  const metricsBrief = [
    `Resumo de metricas - ${((diagnosis as any)?.profile?.handle || (diagnosis as any)?.produto || (diagnosis as any)?.nicho || "perfil ativo")}`,
    `Estagio: ${cycleStage.label} - ${cycleStage.title}`,
    `Plano: ${publishedItems.length}/${planItems.length || 7} publicados, ${organicItems.length} medidos.`,
    `Organico: ${organicTotals.alcance} alcance, ${organicTotals.cliques} cliques, ${organicTotals.leads} leads, ${organicTotals.vendas} vendas, receita ${formatCurrency(organicTotals.receita)}.`,
    totals.impressions
      ? `Campanhas: ${formatNumber(totals.impressions)} impressoes, ${formatNumber(totals.clicks)} cliques, ${formatNumber(totals.conversions)} conversoes, CTR ${ctr.toFixed(2)}%, CPL ${formatCurrency(cpl)}.`
      : "Campanhas: ainda sem metricas registradas.",
    bestOrganic
      ? `Melhor post: ${bestOrganic.dia} - ${bestOrganic.canal}: ${bestOrganic.gancho}`
      : "Melhor post: ainda sem vencedor medido.",
    `Decisao: ${organicDecision}`,
  ]
    .filter(Boolean)
    .join("\n");

  async function copyMetricsBrief() {
    await navigator.clipboard?.writeText(metricsBrief);
    toast.success("Resumo de metricas copiado.");
  }

  return (
    <AppLayout
      title="Métricas & Resultados"
      journeyActive="metricas"
      subtitle="Análise de performance por canal, campanha e período"
    >
      <JourneyNextAction
        title={metricsNextAction.title}
        text={metricsNextAction.text}
        label={metricsNextAction.label}
        onClick={metricsNextAction.onClick}
        disabled={isLoading}
      />

      <section className="grid grid-cols-1 xl:grid-cols-[1.1fr_.9fr] gap-5 mb-6">
        <div
          className={`rounded-3xl p-6 shadow-sm border ${
            cycleStage.tone === "success"
              ? "bg-[#eafff1] border-[#bfeccb]"
              : cycleStage.tone === "warn"
                ? "bg-[#fff8f6] border-[#ffd5ce]"
                : cycleStage.tone === "light"
                  ? "bg-white border-[#e6ebf3]"
                  : "bg-[#071b44] border-[#071b44] text-white"
          }`}
        >
          <p
            className={`text-xs font-black uppercase tracking-widest ${
              cycleStage.tone === "dark" ? "text-white/60" : "text-[#ff3217]"
            }`}
          >
            Fechamento do ciclo
          </p>
          <h2
            className={`text-2xl font-black mt-2 ${
              cycleStage.tone === "dark" ? "text-white" : "text-[#071b44]"
            }`}
          >
            {cycleStage.title}
          </h2>
          <p
            className={`text-sm leading-relaxed mt-3 ${
              cycleStage.tone === "dark" ? "text-white/78" : "text-[#61708a]"
            }`}
          >
            {cycleStage.text}
          </p>
          <div className="flex flex-wrap gap-2 mt-5">
            <button
              type="button"
              onClick={copyMetricsBrief}
              className={`rounded-xl px-4 py-2 text-xs font-black inline-flex items-center gap-2 ${
                cycleStage.tone === "dark"
                  ? "bg-white text-[#071b44]"
                  : "bg-[#071b44] text-white"
              }`}
            >
              <Copy className="w-3.5 h-3.5" /> Copiar resumo
            </button>
            <Link href={hasAnyResult ? "/recalibracao" : "/integracoes"}>
              <a
                className={`rounded-xl border px-4 py-2 text-xs font-black inline-flex items-center gap-2 ${
                  cycleStage.tone === "dark"
                    ? "border-white/20 text-white"
                    : "border-[#e6ebf3] bg-white text-[#071b44]"
                }`}
              >
                {hasAnyResult ? "Abrir aprendizado" : "Abrir publicacao"}{" "}
                <ArrowRight className="w-3.5 h-3.5" />
              </a>
            </Link>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <MiniOrganic label="Publicados" value={publishedItems.length} />
          <MiniOrganic label="Medidos" value={organicItems.length} />
          <MiniOrganic label="Melhor score" value={bestOrganic ? Math.round(organicScore(bestOrganic)) : 0} />
          <MiniOrganic label="Estagio" value={cycleStage.label} />
        </div>
      </section>

      {/* Period selector */}
      <div className="flex items-center gap-3 mb-6">
        <div className="flex items-center gap-1.5">
          {PERIOD_OPTIONS.map(({ label, days }) => (
            <button
              key={days}
              onClick={() => setPeriod(days)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
                period === days
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground hover:bg-muted"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="ml-auto">
          <select
            value={selectedCampaign ?? ""}
            onChange={e =>
              setSelectedCampaign(
                e.target.value ? Number(e.target.value) : undefined
              )
            }
            className="h-8 px-3 rounded-lg bg-card border border-border text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
          >
            <option value="">Todas as campanhas</option>
            {(campaigns ?? []).map(c => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      <OriginNote
        className="mb-3"
        text={isLoading ? "" : campaignMetricsOriginText(allMetrics)}
      />

      {/* KPI cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <MetricCard
          label="Impressões"
          value={formatNumber(totals.impressions)}
          icon={Eye}
          loading={isLoading}
        />
        <MetricCard
          label="Cliques"
          value={formatNumber(totals.clicks)}
          icon={MousePointerClick}
          loading={isLoading}
        />
        <MetricCard
          label="Conversões"
          value={formatNumber(totals.conversions)}
          icon={ShoppingCart}
          loading={isLoading}
        />
        <MetricCard
          label="ROI"
          value={`${roi.toFixed(1)}%`}
          icon={TrendingUp}
          iconColor="text-emerald-400"
          loading={isLoading}
        />
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        <MetricCard
          label="Investimento"
          value={formatCurrency(totals.spend)}
          icon={DollarSign}
          loading={isLoading}
        />
        <MetricCard
          label="Receita"
          value={formatCurrency(totals.revenue)}
          icon={TrendingUp}
          iconColor="text-emerald-400"
          loading={isLoading}
        />
        <MetricCard
          label="CTR"
          value={`${ctr.toFixed(2)}%`}
          icon={MousePointerClick}
          loading={isLoading}
        />
        <MetricCard
          label="CPC Médio"
          value={
            totals.clicks > 0
              ? formatCurrency(totals.spend / totals.clicks)
              : "R$ 0"
          }
          icon={BarChart3}
          loading={isLoading}
        />
      </div>

      <section className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-6">
        <div className="lg:col-span-2 rounded-3xl bg-[#071b44] text-white p-6 shadow-sm">
          <p className="text-xs font-black text-white/60 uppercase tracking-widest">
            Leitura do Agente
          </p>
          <h2 className="text-2xl font-black mt-2">
            O que os números estão dizendo
          </h2>
          <p className="text-sm text-white/80 mt-3 leading-relaxed">
            {leitura}
          </p>
          <div className="flex flex-wrap gap-2 mt-5">
            <Link href="/recalibracao">
              <a className="rounded-xl bg-white text-[#071b44] px-4 py-2 text-xs font-black inline-flex items-center gap-2">
                Abrir acompanhamento <ArrowRight className="w-3.5 h-3.5" />
              </a>
            </Link>
          </div>
        </div>
        <div className="rounded-3xl border border-[#e6ebf3] bg-white p-6 shadow-sm">
          <RefreshCcw className="w-5 h-5 text-[#ff3217] mb-3" />
          <p className="text-xs font-black text-[#61708a] uppercase tracking-wide">
            Próxima decisão
          </p>
          <p className="text-lg font-black text-[#071b44] mt-2">
            {cpl > 0
              ? `CPL atual: ${formatCurrency(cpl)}`
              : "Aguardando conversão"}
          </p>
          <p className="text-sm text-[#61708a] mt-2">
            Use esta leitura no check-in para recalcular o plano com dados
            reais, não só intenção.
          </p>
        </div>
      </section>

      <section className="rounded-3xl border border-[#e6ebf3] bg-white p-6 shadow-sm mb-6">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <p className="text-xs font-black text-[#ff3217] uppercase tracking-wide">
              Resultados organicos manuais
            </p>
            <h2 className="text-2xl font-black text-[#071b44] mt-1">
              O que o plano de 7 dias ja ensinou
            </h2>
            <p className="text-sm text-[#61708a] mt-2">
              Esses numeros vem dos resultados registrados manualmente em
              Publicacao ou no Calendario.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href="/calendario">
              <a className="rounded-xl border border-[#e6ebf3] px-4 py-2 text-xs font-black text-[#071b44] hover:bg-[#f8fafc]">
                Abrir calendario
              </a>
            </Link>
            <Link href="/integracoes">
              <a className="rounded-xl bg-[#071b44] px-4 py-2 text-xs font-black text-white hover:bg-[#0d2a5e]">
                Abrir publicacao
              </a>
            </Link>
          </div>
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-6 gap-3 mt-5">
          <MiniOrganic label="Posts medidos" value={organicItems.length} />
          <MiniOrganic
            label="Alcance"
            value={formatNumber(organicTotals.alcance)}
          />
          <MiniOrganic
            label="Salvos"
            value={formatNumber(organicTotals.salvamentos)}
          />
          <MiniOrganic
            label="Cliques"
            value={formatNumber(organicTotals.cliques)}
          />
          <MiniOrganic
            label="Leads"
            value={formatNumber(organicTotals.leads)}
          />
          <MiniOrganic
            label="Vendas"
            value={formatNumber(organicTotals.vendas)}
          />
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mt-5">
          <div className="rounded-2xl bg-[#071b44] text-white p-4">
            <p className="text-[10px] font-black text-white/60 uppercase">
              Melhor conteudo organico
            </p>
            <p className="text-lg font-black mt-2">
              {bestOrganic
                ? `${bestOrganic.dia} - ${bestOrganic.canal}`
                : "Ainda sem post medido"}
            </p>
            <p className="text-sm text-white/80 mt-1">
              {bestOrganic?.gancho ??
                "Publique e registre resultados para o Agente encontrar o vencedor."}
            </p>
            {bestOrganic?.creativeId ? (
              <button
                type="button"
                onClick={() =>
                  duplicateCreative.mutate({
                    id: Number(bestOrganic.creativeId),
                  })
                }
                disabled={duplicateCreative.isPending}
                className="mt-4 rounded-xl bg-white text-[#071b44] px-4 py-2 text-xs font-black inline-flex items-center gap-2 disabled:opacity-50"
              >
                {duplicateCreative.isPending ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                Criar variacao no Estudio
              </button>
            ) : null}
          </div>
          <div className="rounded-2xl bg-[#fff8f6] border border-[#ffd5ce] p-4">
            <p className="text-[10px] font-black text-[#ff3217] uppercase">
              Receita organica registrada
            </p>
            <p className="text-3xl font-black text-[#071b44] mt-2">
              {formatCurrency(organicTotals.receita)}
            </p>
            <p className="text-xs text-[#61708a] mt-1">
              Soma do que voce informou nos posts medidos. Use para decidir se o
              post merece campanha assistida.
            </p>
          </div>
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-4 mt-5">
          <div className="rounded-2xl border border-[#e6ebf3] bg-[#fbfcff] p-4">
            <p className="text-[10px] font-black text-[#ff3217] uppercase">
              Ranking organico
            </p>
            <div className="space-y-2 mt-3">
              {organicRanking.length ? (
                organicRanking.map((item: any, index: number) => (
                  <div
                    key={`${item.dia}-${index}`}
                    className="rounded-xl border border-[#e6ebf3] bg-white p-3"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-xs font-black text-[#071b44]">
                          {index + 1}. {item.dia} - {item.canal}
                        </p>
                        <p className="text-[11px] text-[#22304b] font-semibold leading-snug mt-1">
                          {item.gancho}
                        </p>
                      </div>
                      <span className="rounded-full bg-[#071b44] text-white px-3 py-1 text-[10px] font-black">
                        {Math.round(organicScore(item))}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-2 mt-2 text-[10px] font-black text-[#61708a]">
                      <span>salvos {item.resultado?.salvamentos ?? 0}</span>
                      <span>cliques {item.resultado?.cliques ?? 0}</span>
                      <span>leads {item.resultado?.leads ?? 0}</span>
                      <span>vendas {item.resultado?.vendas ?? 0}</span>
                    </div>
                    <OriginNote
                      className="mt-1"
                      text={resultOriginText(item.resultado)}
                    />
                  </div>
                ))
              ) : (
                <p className="text-sm text-[#61708a]">
                  Sem posts medidos ainda.
                </p>
              )}
            </div>
          </div>
          <div className="rounded-2xl bg-[#071b44] text-white p-4">
            <p className="text-[10px] font-black text-white/60 uppercase">
              Decisao do ciclo
            </p>
            <p className="text-lg font-black mt-2">{organicDecision}</p>
            <p className="text-xs text-white/70 mt-2">
              O melhor sinal organico deve orientar o proximo diagnostico, o
              Radar e a verba.
            </p>
          </div>
        </div>
      </section>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-6">
        {/* Area chart */}
        <div className="lg:col-span-2 card-premium p-6">
          <h3 className="text-sm font-semibold text-foreground mb-1">
            Evolução Diária
          </h3>
          <p className="text-xs text-muted-foreground mb-5">
            Impressões, cliques e conversões por dia
          </p>
          <ResponsiveContainer width="100%" height={240}>
            <AreaChart
              data={dailyData}
              margin={{ top: 5, right: 5, bottom: 0, left: 0 }}
            >
              <defs>
                <linearGradient id="g1" x1="0" y1="0" x2="0" y2="1">
                  <stop
                    offset="5%"
                    stopColor="oklch(0.62 0.22 280)"
                    stopOpacity={0.3}
                  />
                  <stop
                    offset="95%"
                    stopColor="oklch(0.62 0.22 280)"
                    stopOpacity={0}
                  />
                </linearGradient>
                <linearGradient id="g2" x1="0" y1="0" x2="0" y2="1">
                  <stop
                    offset="5%"
                    stopColor="oklch(0.72 0.18 200)"
                    stopOpacity={0.3}
                  />
                  <stop
                    offset="95%"
                    stopColor="oklch(0.72 0.18 200)"
                    stopOpacity={0}
                  />
                </linearGradient>
              </defs>
              <CartesianGrid
                strokeDasharray="3 3"
                stroke="oklch(0.22 0.010 265)"
                vertical={false}
              />
              <XAxis
                dataKey="date"
                tick={{ fontSize: 10, fill: "oklch(0.56 0.010 265)" }}
                axisLine={false}
                tickLine={false}
                interval="preserveStartEnd"
              />
              <YAxis
                tick={{ fontSize: 10, fill: "oklch(0.56 0.010 265)" }}
                axisLine={false}
                tickLine={false}
                tickFormatter={formatNumber}
              />
              <Tooltip content={<CustomTooltip />} />
              <Legend wrapperStyle={{ fontSize: 11, paddingTop: 12 }} />
              <Area
                type="monotone"
                dataKey="Impressões"
                stroke="oklch(0.62 0.22 280)"
                strokeWidth={2}
                fill="url(#g1)"
              />
              <Area
                type="monotone"
                dataKey="Cliques"
                stroke="oklch(0.72 0.18 200)"
                strokeWidth={2}
                fill="url(#g2)"
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>

        {/* Pie chart */}
        <div className="card-premium p-6">
          <h3 className="text-sm font-semibold text-foreground mb-1">
            Impressões por Canal
          </h3>
          <p className="text-xs text-muted-foreground mb-4">
            Distribuição percentual
          </p>
          {pieData.length === 0 ? (
            <div className="flex items-center justify-center h-48 text-muted-foreground/40">
              <BarChart3 className="w-10 h-10" />
            </div>
          ) : (
            <>
              <ResponsiveContainer width="100%" height={180}>
                <PieChart>
                  <Pie
                    data={pieData}
                    cx="50%"
                    cy="50%"
                    innerRadius={50}
                    outerRadius={80}
                    paddingAngle={3}
                    dataKey="value"
                  >
                    {pieData.map((entry, index) => (
                      <Cell
                        key={entry.name}
                        fill={
                          CHANNEL_COLORS[entry.name] ??
                          `hsl(${index * 90}, 60%, 60%)`
                        }
                      />
                    ))}
                  </Pie>
                  <Tooltip formatter={(v: number) => formatNumber(v)} />
                </PieChart>
              </ResponsiveContainer>
              <div className="space-y-1.5 mt-2">
                {pieData.map(d => (
                  <div
                    key={d.name}
                    className="flex items-center justify-between text-xs"
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className="w-2 h-2 rounded-full"
                        style={{ background: CHANNEL_COLORS[d.name] }}
                      />
                      <ChannelBadge channel={d.name} />
                    </div>
                    <span className="text-muted-foreground">
                      {formatNumber(d.value)}
                    </span>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Bar chart by channel */}
      <div className="card-premium p-6">
        <h3 className="text-sm font-semibold text-foreground mb-1">
          Performance por Canal
        </h3>
        <p className="text-xs text-muted-foreground mb-5">
          Comparativo de cliques, conversões e investimento
        </p>
        {channelData.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 text-center">
            <BarChart3 className="w-10 h-10 text-muted-foreground/30 mb-3" />
            <p className="text-sm text-muted-foreground">
              Nenhuma métrica registrada no período selecionado.
            </p>
          </div>
        ) : (
          <ResponsiveContainer width="100%" height={220}>
            <BarChart
              data={channelData}
              margin={{ top: 5, right: 5, bottom: 0, left: 0 }}
            >
              <CartesianGrid
                strokeDasharray="3 3"
                stroke="oklch(0.22 0.010 265)"
                vertical={false}
              />
              <XAxis
                dataKey="channel"
                tick={{ fontSize: 11, fill: "oklch(0.56 0.010 265)" }}
                axisLine={false}
                tickLine={false}
                tickFormatter={v => v.charAt(0).toUpperCase() + v.slice(1)}
              />
              <YAxis
                tick={{ fontSize: 11, fill: "oklch(0.56 0.010 265)" }}
                axisLine={false}
                tickLine={false}
                tickFormatter={formatNumber}
              />
              <Tooltip content={<CustomTooltip />} />
              <Legend wrapperStyle={{ fontSize: 11, paddingTop: 12 }} />
              <Bar
                dataKey="Cliques"
                fill="oklch(0.62 0.22 280)"
                radius={[4, 4, 0, 0]}
              />
              <Bar
                dataKey="Conversões"
                fill="oklch(0.68 0.20 150)"
                radius={[4, 4, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>
    </AppLayout>
  );
}
