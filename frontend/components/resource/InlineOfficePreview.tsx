"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { fetchResourcePreview } from "@/lib/api/resource-api";
import { sanitizeSheetHtml } from "@/lib/sanitize-sheet-html";
import { translate, useI18n } from "@/lib/i18n";

export type OfficeKind = "docx" | "sheet";

export function officeKindOf(mimeType: string, fileName: string): OfficeKind | null {
  const mime = mimeType.toLowerCase();
  const name = fileName.toLowerCase();
  if (mime.includes("wordprocessingml.document") || name.endsWith(".docx")) return "docx";
  if (mime.includes("spreadsheetml.sheet") || mime.includes("ms-excel") || mime === "text/csv" || /\.(xlsx|xls|csv)$/.test(name))
    return "sheet";
  return null;
}

interface InlineOfficePreviewProps {
  resourceId: string;
  fileName: string;
  mimeType: string;
}

export default function InlineOfficePreview({ resourceId, fileName, mimeType }: InlineOfficePreviewProps) {
  const { t } = useI18n();
  const kind = officeKindOf(mimeType, fileName);
  const docxRef = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState("");
  const [sheetNames, setSheetNames] = useState<string[]>([]);
  const [activeSheet, setActiveSheet] = useState("");
  const [sheetHtml, setSheetHtml] = useState("");
  const workbookRef = useRef<import("xlsx").WorkBook | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const preview = await fetchResourcePreview(resourceId);
        const res = await fetch(preview.url);
        if (!res.ok) throw new Error(res.status === 401 || res.status === 403 ? translate("docPreview.linkExpired") : `HTTP ${res.status}`);
        if (kind === "docx") {
          const blob = await res.blob();
          if (!active || !docxRef.current) return;
          const docx = await import("docx-preview");
          docxRef.current.innerHTML = "";
          await docx.renderAsync(blob, docxRef.current);
        } else {
          const buffer = await res.arrayBuffer();
          if (!active) return;
          const XLSX = await import("xlsx");
          const workbook = XLSX.read(buffer, { type: "array" });
          workbookRef.current = workbook;
          const names = workbook.SheetNames ?? [];
          setSheetNames(names);
          const first = names[0] ?? "";
          setActiveSheet(first);
          if (first) setSheetHtml(sanitizeSheetHtml(XLSX.utils.sheet_to_html(workbook.Sheets[first], { editable: false })));
        }
        if (active) setStatus("ready");
      } catch (err) {
        if (!active) return;
        setError((err as Error)?.message || translate("docPreview.inlineReadFailed"));
        setStatus("error");
      }
    })();
    return () => {
      active = false;
    };
  }, [resourceId, kind]);

  useEffect(() => {
    const wb = workbookRef.current;
    if (!wb || !activeSheet || !wb.Sheets[activeSheet]) return;
    let active = true;
    import("xlsx").then((XLSX) => {
      if (active) setSheetHtml(sanitizeSheetHtml(XLSX.utils.sheet_to_html(wb.Sheets[activeSheet], { editable: false })));
    });
    return () => {
      active = false;
    };
  }, [activeSheet]);

  if (!kind) return null;

  return (
    <div className="relative">
      {status === "loading" && (
        <div className="grid h-[40vh] place-items-center text-slate-500">
          <span className="flex items-center gap-2 text-[13px]">
            <Loader2 className="h-5 w-5 animate-spin text-brand" />{" "}
            {kind === "docx" ? t("docPreview.inlineLoadingWord") : t("docPreview.inlineLoadingSheet")}
          </span>
        </div>
      )}
      {status === "error" && (
        <div className="m-5 rounded-xl bg-amber-50 p-4 text-[13.5px] text-amber-800">
          {t("docPreview.inlineCannotPreview", { error })}
        </div>
      )}
      {kind === "docx" ? (
        <div
          ref={docxRef}
          className={`docx-inline max-h-[78vh] overflow-auto bg-slate-100 p-3 ${status === "ready" ? "" : "hidden"}`}
        />
      ) : (
        status === "ready" && (
          <div>
            {sheetNames.length > 1 && (
              <div className="flex flex-wrap gap-1 border-b border-slate-200 bg-slate-50 px-3 py-2">
                {sheetNames.map((name) => (
                  <button
                    key={name}
                    type="button"
                    onClick={() => setActiveSheet(name)}
                    className={`rounded-md px-2.5 py-1 text-[12px] font-semibold ${
                      activeSheet === name ? "bg-brand text-white" : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100"
                    }`}
                  >
                    {name}
                  </button>
                ))}
              </div>
            )}
            <div
              className="spreadsheet-container max-h-[70vh] overflow-auto p-3 font-mono text-xs"
              dangerouslySetInnerHTML={{ __html: sheetHtml }}
            />
          </div>
        )
      )}
    </div>
  );
}
