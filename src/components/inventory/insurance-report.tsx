"use client";

import { useRouter } from "next/navigation";
import { Download, FileJson, Printer } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  ITEM_STATUS_OPTIONS,
  formatMoney,
  itemConditionLabel,
  itemStatusBadgeVariant,
  itemStatusLabel,
} from "@/lib/items";
import {
  INSURANCE_GROUP_OPTIONS,
  documentBadgeLabel,
  documentBadgeTone,
  type InsuranceGroupBy,
  type InsuranceReportData,
} from "@/lib/reports";

export interface ReportFilterOption {
  id: string;
  name: string;
}

export interface ReportFilterValues {
  locationId?: string;
  categoryId?: string;
  status?: string;
  missingDocuments?: string;
  groupBy?: string;
}

interface InsuranceReportProps {
  propertyId: string;
  propertySlug: string;
  currency: string;
  report: InsuranceReportData;
  locations: ReportFilterOption[];
  categories: ReportFilterOption[];
  filters: ReportFilterValues;
}

const ANY = "all";

function buildQuery(filters: ReportFilterValues, extra: Record<string, string> = {}): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries({ ...filters, ...extra })) {
    if (value !== undefined && value !== "" && value !== ANY) params.set(key, value);
  }
  const query = params.toString();
  return query ? `?${query}` : "";
}

export function InsuranceReport({
  propertyId,
  propertySlug,
  currency,
  report,
  locations,
  categories,
  filters,
}: InsuranceReportProps) {
  const router = useRouter();

  function navigate(overrides: Record<string, string | undefined>) {
    const merged: Record<string, string | undefined> = { ...filters, ...overrides };
    const current = new URLSearchParams();
    for (const [key, value] of Object.entries(merged)) {
      if (value !== undefined && value !== "" && value !== ANY) current.set(key, value);
    }
    const query = current.toString();
    router.push(
      `/p/${propertySlug}/inventory/reports${query ? `?${query}` : ""}`,
    );
  }

  const totalsEntries = Object.entries(report.totalsByCurrency);
  const exportBase = `/api/v1/properties/${propertyId}/reports/insurance`;
  const csvHref = `${exportBase}${buildQuery(filters, { format: "csv" })}`;
  const jsonHref = `${exportBase}${buildQuery(filters, { format: "json" })}`;
  const groupBy = (report.groupBy ?? "category") as InsuranceGroupBy;
  const totalItems = totalsEntries.reduce((sum, [, totals]) => sum + totals.count, 0);
  const missingTotal = report.missingPhotoCount + report.missingReceiptCount;

  return (
    <div className="mt-8 space-y-6">
      <div className="flex flex-wrap items-end gap-4 rounded-[1rem] bg-card p-5 ring-1 ring-foreground/10">
        <div className="w-full sm:w-[190px]">
          <Label htmlFor="report-location" className="text-xs text-muted-foreground">
            Location
          </Label>
          <Select
            items={[
              { value: ANY, label: "Any location" },
              ...locations.map((location) => ({ value: location.id, label: location.name })),
            ]}
            value={filters.locationId ?? ANY}
            onValueChange={(value) => {
              if (typeof value === "string") navigate({ locationId: value === ANY ? undefined : value });
            }}
          >
            <SelectTrigger id="report-location" className="mt-1.5 h-9 w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ANY}>Any location</SelectItem>
              {locations.map((location) => (
                <SelectItem key={location.id} value={location.id}>
                  {location.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="w-full sm:w-[190px]">
          <Label htmlFor="report-category" className="text-xs text-muted-foreground">
            Category
          </Label>
          <Select
            items={[
              { value: ANY, label: "Any category" },
              ...categories.map((category) => ({ value: category.id, label: category.name })),
            ]}
            value={filters.categoryId ?? ANY}
            onValueChange={(value) => {
              if (typeof value === "string") navigate({ categoryId: value === ANY ? undefined : value });
            }}
          >
            <SelectTrigger id="report-category" className="mt-1.5 h-9 w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ANY}>Any category</SelectItem>
              {categories.map((category) => (
                <SelectItem key={category.id} value={category.id}>
                  {category.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="w-full sm:w-[170px]">
          <Label htmlFor="report-status" className="text-xs text-muted-foreground">
            Status
          </Label>
          <Select
            items={[
              { value: ANY, label: "Any status" },
              ...ITEM_STATUS_OPTIONS.map((option) => ({ ...option })),
            ]}
            value={filters.status ?? ANY}
            onValueChange={(value) => {
              if (typeof value === "string") navigate({ status: value === ANY ? undefined : value });
            }}
          >
            <SelectTrigger id="report-status" className="mt-1.5 h-9 w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ANY}>Any status</SelectItem>
              {ITEM_STATUS_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="w-full sm:w-[170px]">
          <Label htmlFor="report-group" className="text-xs text-muted-foreground">
            Group by
          </Label>
          <Select
            items={INSURANCE_GROUP_OPTIONS.map((option) => ({ ...option }))}
            value={groupBy}
            onValueChange={(value) => {
              if (typeof value === "string" && value !== groupBy) navigate({ groupBy: value });
            }}
          >
            <SelectTrigger id="report-group" className="mt-1.5 h-9 w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {INSURANCE_GROUP_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex items-center gap-2 pb-1.5">
          <Switch
            id="report-missing"
            checked={filters.missingDocuments === "true"}
            onCheckedChange={(checked) =>
              navigate({ missingDocuments: checked ? "true" : undefined })
            }
          />
          <Label htmlFor="report-missing" className="text-sm text-foreground">
            Missing documents only
          </Label>
        </div>
      </div>

      <div data-print-root className="space-y-6 bg-background">
        {totalsEntries.map(([code, totals]) => (
          <section key={code} aria-label={`Totals in ${code}`}>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
              <Card className="gap-2 py-4">
                <CardHeader className="px-5 pb-0">
                  <CardDescription>Items on schedule</CardDescription>
                  <CardTitle className="font-heading text-2xl">{totals.count}</CardTitle>
                </CardHeader>
              </Card>
              <Card className="gap-2 py-4">
                <CardHeader className="px-5 pb-0">
                  <CardDescription>Purchase cost</CardDescription>
                  <CardTitle className="font-heading text-2xl">
                    {formatMoney(totals.purchaseCostCents, code)}
                  </CardTitle>
                </CardHeader>
              </Card>
              <Card className="gap-2 py-4">
                <CardHeader className="px-5 pb-0">
                  <CardDescription>Current value</CardDescription>
                  <CardTitle className="font-heading text-2xl">
                    {formatMoney(totals.currentValueCents, code)}
                  </CardTitle>
                </CardHeader>
              </Card>
              <Card className="gap-2 py-4">
                <CardHeader className="px-5 pb-0">
                  <CardDescription>Replacement cost</CardDescription>
                  <CardTitle className="font-heading text-2xl">
                    {formatMoney(totals.replacementCostCents, code)}
                  </CardTitle>
                </CardHeader>
              </Card>
              <Card className="gap-2 py-4">
                <CardHeader className="px-5 pb-0">
                  <CardDescription>Insured value</CardDescription>
                  <CardTitle className="font-heading text-2xl">
                    {formatMoney(totals.insuredValueCents, code)}
                  </CardTitle>
                </CardHeader>
              </Card>
            </div>
          </section>
        ))}

        <Card className="gap-0 py-0">
          <CardHeader className="border-b border-border/70 px-6 py-5">
            <CardTitle>Documents</CardTitle>
            <CardDescription>
              {missingTotal === 0
                ? "Every item in this view has a photo and a receipt on file."
                : `${report.missingPhotoCount} ${report.missingPhotoCount === 1 ? "item is" : "items are"} missing a photo, and ${report.missingReceiptCount} ${report.missingReceiptCount === 1 ? "is" : "are"} missing a receipt.`}
            </CardDescription>
          </CardHeader>
          <CardContent className="px-6 py-6">
            {totalItems === 0 ? (
              <div className="rounded-[1rem] bg-muted/20 px-6 py-10 text-center ring-1 ring-foreground/10">
                <p className="font-heading text-lg font-semibold text-foreground">
                  Nothing matches these filters
                </p>
                <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted-foreground">
                  Adjust the filters above to see items on the valuation schedule.
                </p>
              </div>
            ) : (
              <div className="space-y-6">
                {report.groups.map((group) => (
                  <div key={group.key}>
                    <div className="flex items-baseline justify-between gap-3">
                      <h3 className="font-heading text-base font-semibold text-foreground">
                        {group.key}
                      </h3>
                      <span className="text-xs text-muted-foreground">
                        {group.items.length} {group.items.length === 1 ? "item" : "items"}
                      </span>
                    </div>
                    <div className="mt-3 overflow-x-auto rounded-[0.75rem] ring-1 ring-foreground/10">
                      <Table>
                        <TableHeader>
                          <TableRow className="hover:bg-transparent">
                            <TableHead>Item</TableHead>
                            <TableHead>Asset tag</TableHead>
                            <TableHead>Category</TableHead>
                            <TableHead>Location</TableHead>
                            <TableHead>Status</TableHead>
                            <TableHead className="text-right">Current value</TableHead>
                            <TableHead className="text-right">Replacement</TableHead>
                            <TableHead className="text-right">Insured</TableHead>
                            <TableHead>Documents</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {group.items.map((row) => (
                            <TableRow key={row.id}>
                              <TableCell>
                                <div className="font-medium text-foreground">{row.name}</div>
                                <div className="mt-0.5 text-xs text-muted-foreground">
                                  {itemConditionLabel(row.condition)}
                                </div>
                              </TableCell>
                              <TableCell className="font-mono text-xs text-muted-foreground">
                                {row.assetTag ?? "—"}
                              </TableCell>
                              <TableCell>{row.categoryName ?? "Uncategorized"}</TableCell>
                              <TableCell>{row.locationName ?? "Unassigned"}</TableCell>
                              <TableCell>
                                <Badge variant={itemStatusBadgeVariant(row.status)}>
                                  {itemStatusLabel(row.status)}
                                </Badge>
                              </TableCell>
                              <TableCell className="text-right tabular-nums">
                                {formatMoney(row.currentValueCents, currency)}
                              </TableCell>
                              <TableCell className="text-right tabular-nums">
                                {formatMoney(row.replacementCostCents, currency)}
                              </TableCell>
                              <TableCell className="text-right tabular-nums">
                                {formatMoney(row.insuredValueCents, currency)}
                              </TableCell>
                              <TableCell>
                                <div className="flex flex-wrap gap-1.5">
                                  <Badge variant={documentBadgeTone(row.hasPhoto)}>
                                    {documentBadgeLabel("photo", row.hasPhoto)}
                                  </Badge>
                                  <Badge variant={documentBadgeTone(row.hasReceipt)}>
                                    {documentBadgeLabel("receipt", row.hasReceipt)}
                                  </Badge>
                                </div>
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" className="h-9 gap-1.5 px-4" onClick={() => window.print()}>
          <Printer className="size-4" aria-hidden />
          Print report
        </Button>
        <a href={csvHref} className={buttonVariants({ variant: "outline", className: "h-9 gap-1.5 px-3" })}>
          <Download className="size-4" aria-hidden />
          Export CSV
        </a>
        <a
          href={jsonHref}
          target="_blank"
          rel="noreferrer"
          className={buttonVariants({ variant: "outline", className: "h-9 gap-1.5 px-3" })}
        >
          <FileJson className="size-4" aria-hidden />
          Export JSON
        </a>
      </div>
    </div>
  );
}
