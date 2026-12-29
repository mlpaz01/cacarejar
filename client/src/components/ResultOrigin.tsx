import { cn } from "@/lib/utils";

const fmt = (value: number | string | Date) =>
  new Date(value).toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });

/** De onde veio o resultado de um post do plano. Hoje a única origem é o que o cliente digita. */
export function resultOriginText(resultado?: { registradoEm?: number } | null) {
  if (!resultado) return "";
  return resultado.registradoEm
    ? `Informado por voce em ${fmt(resultado.registradoEm)}`
    : "Informado por voce, sem data registrada";
}

/** De onde vieram as métricas de campanha (tabela metrics). */
export function campaignMetricsOriginText(
  rows?: Array<{ date: string | Date; createdAt?: string | Date }> | null
) {
  if (!rows?.length)
    return "Sem fonte conectada. Estes numeros aparecem quando houver campanha real registrada.";
  const last = Math.max(...rows.map(r => new Date(r.date).getTime()));
  return `Fonte: metricas registradas nas campanhas. Ultimo registro em ${fmt(last)}.`;
}

export function OriginNote({
  text,
  className,
}: {
  text: string;
  className?: string;
}) {
  if (!text) return null;
  return (
    <p className={cn("text-[11px] font-semibold text-[#61708a]", className)}>
      {text}
    </p>
  );
}
