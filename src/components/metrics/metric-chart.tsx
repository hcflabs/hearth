"use client";

import { useState } from "react";
import { CartesianGrid, Line, LineChart, XAxis, YAxis } from "recharts";
import { Button } from "@/components/ui/button";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatMetricNumber, type ChartPoint } from "@/lib/metrics";

interface MetricChartProps {
  points: ChartPoint[];
  kind: string;
  unit: string;
  metricName: string;
}

export function MetricChart({ points, kind, unit, metricName }: MetricChartProps) {
  const [view, setView] = useState<"chart" | "table">("chart");
  const hasValues = points.some((point) => point.value !== null);

  const config: ChartConfig = {
    value: {
      label: metricName,
      color: "var(--chart-1)",
    },
  };

  const data = points.map((point) => ({
    label: point.label,
    value: point.value,
  }));

  return (
    <section className="rounded-[1rem] bg-card p-5 ring-1 ring-foreground/10">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-heading text-lg font-semibold text-foreground">Over time</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Each point is a bucket of readings, connected plainly over time.
          </p>
        </div>
        <div className="flex items-center gap-1 rounded-[0.625rem] bg-muted/60 p-1">
          <Button
            type="button"
            size="sm"
            variant={view === "chart" ? "default" : "ghost"}
            className="h-7 px-2.5 text-xs"
            onClick={() => setView("chart")}
          >
            Chart
          </Button>
          <Button
            type="button"
            size="sm"
            variant={view === "table" ? "default" : "ghost"}
            className="h-7 px-2.5 text-xs"
            onClick={() => setView("table")}
          >
            Table
          </Button>
        </div>
      </div>

      {!hasValues ? (
        <p className="rounded-[0.75rem] bg-muted/50 px-4 py-8 text-center text-sm text-muted-foreground">
          No readings in this range yet. Add a reading below and it will appear here.
        </p>
      ) : view === "chart" ? (
        <ChartContainer config={config} className="h-[260px] w-full">
          <LineChart data={data} margin={{ top: 8, right: 12, bottom: 8, left: 4 }}>
            <CartesianGrid vertical={false} strokeDasharray="3 3" />
            <XAxis
              dataKey="label"
              tickLine={false}
              axisLine={false}
              interval={Math.max(0, Math.ceil(data.length / 6) - 1)}
              tickMargin={8}
            />
            <YAxis
              tickLine={false}
              axisLine={false}
              width={56}
              tickFormatter={(value: number) => formatMetricNumber(value, kind, unit)}
            />
            <ChartTooltip
              cursor={false}
              content={
                <ChartTooltipContent
                  labelKey="label"
                  formatter={(value) => {
                    const numeric = typeof value === "number" ? value : Number(value);
                    return (
                      <span className="font-mono tabular-nums">
                        {formatMetricNumber(Number.isFinite(numeric) ? numeric : null, kind, unit)}
                      </span>
                    );
                  }}
                />
              }
            />
            <Line
              dataKey="value"
              type="linear"
              stroke="var(--color-value)"
              strokeWidth={2}
              dot={{ r: 3, strokeWidth: 0, fill: "var(--color-value)" }}
              activeDot={{ r: 4 }}
              connectNulls={true}
              isAnimationActive={false}
            />
          </LineChart>
        </ChartContainer>
      ) : (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Period</TableHead>
                <TableHead className="text-right">Value</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {points.map((point) => (
                <TableRow key={point.bucketStart}>
                  <TableCell>{point.label}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatMetricNumber(point.value, kind, unit)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </section>
  );
}
