"use client";

import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export interface ExportOption {
  module: string;
  label: string;
}

interface ExportMenuProps {
  propertyId: string;
  options: ExportOption[];
  datasetId?: string;
  label?: string;
}

/**
 * Warm, calm CSV export menu. Links straight to the authenticated export
 * endpoint so the browser saves the file without leaving the page.
 */
export function ExportMenu({ propertyId, options, datasetId, label = "Export" }: ExportMenuProps) {
  function downloadHref(href: string) {
    const anchor = document.createElement("a");
    anchor.href = href;
    anchor.download = "";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  }

  function download(module: string) {
    const query = datasetId ? `?datasetId=${encodeURIComponent(datasetId)}` : "";
    downloadHref(`/api/v1/export/${propertyId}/csv/${module}${query}`);
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button type="button" variant="outline" className="h-9 gap-1.5 px-3.5">
            <Download className="size-4" aria-hidden />
            {label}
          </Button>
        }
      />
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Save a CSV copy</DropdownMenuLabel>
          {options.map((option) => (
            <DropdownMenuItem key={option.module} onClick={() => download(option.module)}>
              {option.label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuLabel>Full property backup</DropdownMenuLabel>
          <DropdownMenuItem onClick={() => downloadHref(`/api/v1/export/${propertyId}`)}>
            Everything as JSON
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => downloadHref(`/api/v1/export/${propertyId}?attachments=zip`)}
          >
            Everything with files (zip)
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
