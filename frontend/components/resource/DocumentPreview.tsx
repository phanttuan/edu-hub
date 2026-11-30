'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  X,
  Download,
  RotateCw,
  FileText,
  FileSpreadsheet,
  FileImage,
  FileVideo,
  File,
  AlertCircle,
  ExternalLink,
} from 'lucide-react';
import {
  fetchResourcePreview,
  triggerResourceDownload,
} from '@/lib/api/resource-api';
import { toast } from '@/app/components/common/Toast';
import { sanitizeSheetHtml } from '@/lib/sanitize-sheet-html';
import type { ResourcePreviewResponse } from '@/lib/types/resource';
import { translate, useI18n } from '@/lib/i18n';

interface DocumentPreviewProps {
  resourceId: string | null;
  isOpen: boolean;
  onClose: () => void;
  initialFileName?: string;
  initialFileSize?: number | string;
  initialMimeType?: string;
}

function formatFileSize(bytes?: number | string): string {
  if (!bytes) return '';
  const num = typeof bytes === 'string' ? parseInt(bytes, 10) : bytes;
  if (isNaN(num) || num <= 0) return '';
  if (num < 1024) return `${num} B`;
  if (num < 1024 * 1024) return `${(num / 1024).toFixed(1)} KB`;
  return `${(num / (1024 * 1024)).toFixed(1)} MB`;
}

function getFileTypeCategory(mimeType: string, filename: string): 'pdf' | 'docx' | 'sheet' | 'image' | 'video' | 'other' {
  const lowerMime = (mimeType || '').toLowerCase();
  const lowerName = (filename || '').toLowerCase();

  if (lowerMime === 'application/pdf' || lowerName.endsWith('.pdf')) {
    return 'pdf';
  }
  if (
    lowerMime.includes('wordprocessingml.document') ||
    lowerName.endsWith('.docx')
  ) {
    return 'docx';
  }
  if (
    lowerMime.includes('spreadsheetml.sheet') ||
    lowerMime.includes('ms-excel') ||
    lowerMime === 'text/csv' ||
    lowerName.endsWith('.xlsx') ||
    lowerName.endsWith('.xls') ||
    lowerName.endsWith('.csv')
  ) {
    return 'sheet';
  }
  if (
    lowerMime.startsWith('image/') ||
    /\.(jpg|jpeg|png|gif|webp|svg|bmp)$/i.test(lowerName)
  ) {
    return 'image';
  }
  if (
    lowerMime.startsWith('video/') ||
    /\.(mp4|webm|ogg|mov|mkv)$/i.test(lowerName)
  ) {
    return 'video';
  }

  return 'other';
}

function FileTypeIcon({ category }: { category: string }) {
  switch (category) {
    case 'pdf':
      return <FileText className="h-5 w-5 text-red-500" />;
    case 'docx':
      return <FileText className="h-5 w-5 text-blue-500" />;
    case 'sheet':
      return <FileSpreadsheet className="h-5 w-5 text-emerald-500" />;
    case 'image':
      return <FileImage className="h-5 w-5 text-purple-500" />;
    case 'video':
      return <FileVideo className="h-5 w-5 text-amber-500" />;
    default:
      return <File className="h-5 w-5 text-slate-500" />;
  }
}

export default function DocumentPreview({
  resourceId,
  isOpen,
  onClose,
  initialFileName,
  initialFileSize,
  initialMimeType,
}: DocumentPreviewProps) {
  const { t } = useI18n();
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [previewData, setPreviewData] = useState<ResourcePreviewResponse | null>(null);
  const [downloading, setDownloading] = useState<boolean>(false);
  const [activeSheet, setActiveSheet] = useState<string>('');
  const [sheetNames, setSheetNames] = useState<string[]>([]);
  const [sheetHtml, setSheetHtml] = useState<string>('');

  const docxContainerRef = useRef<HTMLDivElement | null>(null);
  const retryCountRef = useRef<number>(0);
  const workbookRef = useRef<import('xlsx').WorkBook | null>(null);

  const loadPreview = useCallback(async () => {
    if (!resourceId) return;
    setLoading(true);
    setError(null);

    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const data = await fetchResourcePreview(resourceId);
        setPreviewData(data);
        retryCountRef.current = 0;
        break;
      } catch (err: unknown) {
        if (attempt === 0) continue;
        setError((err as Error)?.message || translate('docPreview.loadUrlFailed'));
      }
    }
    setLoading(false);
  }, [resourceId]);

  useEffect(() => {
    let active = true;
    retryCountRef.current = 0;
    workbookRef.current = null;
    void Promise.resolve().then(() => {
      if (!active) return;
      if (isOpen && resourceId) {
        setSheetNames([]);
        setSheetHtml('');
        setActiveSheet('');
        void loadPreview();
      } else {
        setPreviewData(null);
        setError(null);
      }
    });
    return () => {
      active = false;
    };
  }, [isOpen, resourceId, loadPreview]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!previewData?.url || !docxContainerRef.current) return;
    const category = getFileTypeCategory(
      previewData.mimeType || initialMimeType || '',
      previewData.fileName || initialFileName || '',
    );

    if (category !== 'docx') return;

    let isMounted = true;
    const container = docxContainerRef.current;
    container.innerHTML = `<div class="text-center py-8 text-slate-500">${translate('docPreview.preparingWord')}</div>`;

    async function renderDocx() {
      try {
        const response = await fetch(previewData!.url);
        if (response.status === 401 || response.status === 403) {
          if (retryCountRef.current === 0) {
            retryCountRef.current += 1;
            await loadPreview();
            return;
          }
          throw new Error(translate('docPreview.linkExpired'));
        }

        const blob = await response.blob();
        if (!isMounted) return;

        const docx = await import('docx-preview');
        container.innerHTML = '';
        await docx.renderAsync(blob, container);
      } catch {
        if (!isMounted) return;
        container.innerHTML = `
          <div class="p-6 text-center text-slate-500">
            <p class="text-sm font-medium text-red-600 mb-2">${translate('docPreview.wordRenderFailed')}</p>
            <p class="text-xs text-slate-400">${translate('docPreview.wordDownloadHint')}</p>
          </div>
        `;
      }
    }

    renderDocx();

    return () => {
      isMounted = false;
    };
  }, [previewData, initialMimeType, initialFileName, loadPreview]);

  useEffect(() => {
    if (!previewData?.url) return;
    const category = getFileTypeCategory(
      previewData.mimeType || initialMimeType || '',
      previewData.fileName || initialFileName || '',
    );

    if (category !== 'sheet') return;

    let isMounted = true;

    async function loadSpreadsheet() {
      try {
        const response = await fetch(previewData!.url);
        if (response.status === 401 || response.status === 403) {
          if (retryCountRef.current === 0) {
            retryCountRef.current += 1;
            await loadPreview();
            return;
          }
          throw new Error(translate('docPreview.linkExpired'));
        }

        const arrayBuffer = await response.arrayBuffer();
        if (!isMounted) return;

        const XLSX = await import('xlsx');
        const workbook = XLSX.read(arrayBuffer, { type: 'array' });
        if (!isMounted) return;
        workbookRef.current = workbook;
        const names = workbook.SheetNames || [];
        setSheetNames(names);

        const first = names[0] ?? '';
        setActiveSheet(first);
        setSheetHtml(
          first && workbook.Sheets[first]
            ? sanitizeSheetHtml(XLSX.utils.sheet_to_html(workbook.Sheets[first], { editable: false }))
            : '',
        );
      } catch {
        if (!isMounted) return;
        workbookRef.current = null;
        setSheetHtml(
          `<p style="padding:16px;color:#92400e">${translate('docPreview.sheetReadFailed')}</p>`,
        );
      }
    }

    loadSpreadsheet();

    return () => {
      isMounted = false;
    };
  }, [previewData, initialMimeType, initialFileName, loadPreview]);

  useEffect(() => {
    const workbook = workbookRef.current;
    if (!workbook || !activeSheet || !workbook.Sheets[activeSheet]) return;
    let isMounted = true;
    import('xlsx').then((XLSX) => {
      if (!isMounted) return;
      setSheetHtml(sanitizeSheetHtml(XLSX.utils.sheet_to_html(workbook.Sheets[activeSheet], { editable: false })));
    });
    return () => {
      isMounted = false;
    };
  }, [activeSheet]);

  const handleDownload = async () => {
    if (!resourceId) return;
    try {
      setDownloading(true);
      const fileName = previewData?.fileName || initialFileName;
      await triggerResourceDownload(resourceId, fileName);
    } catch (err: unknown) {
      toast.error(t('docPreview.downloadFailedTitle'), (err as Error)?.message || t('docPreview.tryAgainLater'));
    } finally {
      setDownloading(false);
    }
  };

  if (!isOpen) return null;

  const fileName = previewData?.fileName || initialFileName || t('docPreview.defaultFileName');
  const fileSizeStr = formatFileSize(initialFileSize);
  const mimeType = previewData?.mimeType || initialMimeType || '';
  const category = getFileTypeCategory(mimeType, fileName);

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-900/60 backdrop-blur-sm"
    >
      <button
        type="button"
        aria-label={t('docPreview.closeAria')}
        tabIndex={-1}
        onClick={onClose}
        className="absolute inset-0 cursor-default"
      />
      <div className="relative flex flex-col w-full max-w-5xl h-[88vh] bg-white rounded-2xl shadow-2xl overflow-hidden border border-slate-200">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-100 bg-white">
          <div className="flex items-center space-x-3 overflow-hidden">
            <div className="p-2 rounded-xl bg-slate-50 border border-slate-100 shrink-0">
              <FileTypeIcon category={category} />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-semibold text-slate-900 truncate max-w-md sm:max-w-xl" title={fileName}>
                {fileName}
              </h3>
              <div className="flex items-center space-x-2 text-xs text-slate-400 mt-0.5">
                <span className="uppercase font-mono font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                  {category}
                </span>
                {fileSizeStr && (
                  <>
                    <span>•</span>
                    <span>{fileSizeStr}</span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center space-x-2">
            <button
              onClick={() => void loadPreview()}
              disabled={loading}
              title={t('docPreview.reloadTitle')}
              className="p-2 text-slate-500 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition disabled:opacity-40"
            >
              <RotateCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              onClick={onClose}
              aria-label={t('docPreview.closeAria')}
              className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-lg transition"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 bg-slate-50 overflow-auto p-4 flex flex-col items-center justify-center relative">
          {loading ? (
            <div className="flex flex-col items-center space-y-3">
              <div className="w-8 h-8 border-3 border-blue-600 border-t-transparent rounded-full animate-spin" />
              <p className="text-sm font-medium text-slate-600">{t('docPreview.loadingPreview')}</p>
            </div>
          ) : error ? (
            <div className="max-w-md p-6 bg-white rounded-xl border border-red-100 shadow-sm text-center">
              <div className="w-12 h-12 rounded-full bg-red-50 text-red-500 mx-auto flex items-center justify-center mb-3">
                <AlertCircle className="h-6 w-6" />
              </div>
              <h4 className="text-base font-semibold text-slate-800 mb-1">{t('docPreview.loadFailedHeading')}</h4>
              <p className="text-sm text-slate-500 mb-4">{error}</p>
              <div className="flex items-center justify-center space-x-2">
                <button
                  onClick={() => void loadPreview()}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition flex items-center space-x-1.5"
                >
                  <RotateCw className="h-3.5 w-3.5" />
                  <span>{t('docPreview.retry')}</span>
                </button>
                <button
                  onClick={handleDownload}
                  disabled={downloading}
                  className="px-4 py-2 text-sm font-medium text-white bg-brand hover:bg-blue-700 rounded-lg transition flex items-center space-x-1.5"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>{t('docPreview.downloadToDevice')}</span>
                </button>
              </div>
            </div>
          ) : previewData?.url ? (
            <>
              {category === 'pdf' && (
                <iframe
                  src={previewData.url}
                  className="w-full h-full rounded-xl border border-slate-200 bg-white shadow-sm"
                  title={fileName}
                />
              )}

              {category === 'docx' && (
                <div className="w-full h-full overflow-auto bg-white rounded-xl border border-slate-200 p-6 sm:p-10 shadow-sm">
                  <div ref={docxContainerRef} className="max-w-4xl mx-auto docx-content" />
                </div>
              )}

              {category === 'sheet' && (
                <div className="w-full h-full flex flex-col bg-white rounded-xl border border-slate-200 overflow-hidden shadow-sm">
                  {sheetNames.length > 1 && (
                    <div className="flex items-center space-x-1 px-4 py-2 border-b border-slate-200 bg-slate-50 overflow-x-auto">
                      {sheetNames.map((name) => (
                        <button
                          key={name}
                          onClick={() => setActiveSheet(name)}
                          className={`px-3 py-1 text-xs font-medium rounded-lg transition ${
                            activeSheet === name
                              ? 'bg-emerald-600 text-white shadow-sm'
                              : 'text-slate-600 hover:bg-slate-200'
                          }`}
                        >
                          {name}
                        </button>
                      ))}
                    </div>
                  )}
                  <div
                    className="flex-1 overflow-auto p-4 text-xs font-mono spreadsheet-container"
                    dangerouslySetInnerHTML={{ __html: sheetHtml }}
                  />
                </div>
              )}

              {category === 'image' && (
                <div className="w-full h-full flex items-center justify-center p-4">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={previewData.url}
                    alt={fileName}
                    className="max-h-[72vh] max-w-full object-contain rounded-xl shadow-md border border-slate-200 bg-white"
                  />
                </div>
              )}

              {category === 'video' && (
                <div className="w-full h-full flex items-center justify-center p-4">
                  <video
                    src={previewData.url}
                    controls
                    className="max-h-[72vh] max-w-full rounded-xl shadow-lg border border-slate-900 bg-black"
                  />
                </div>
              )}

              {category === 'other' && (
                <div className="max-w-md p-8 bg-white rounded-2xl border border-slate-200 shadow-md text-center">
                  <div className="w-16 h-16 rounded-2xl bg-amber-50 text-amber-600 mx-auto flex items-center justify-center mb-4">
                    <File className="h-8 w-8" />
                  </div>
                  <h4 className="text-lg font-bold text-slate-800 mb-2">
                    {t('docPreview.unsupportedHeading')}
                  </h4>
                  <p className="text-sm text-slate-500 mb-6 leading-relaxed">
                    {t('docPreview.unsupportedBodyPrefix')}{' '}
                    <strong className="text-slate-700">{fileName}</strong>{' '}
                    {t('docPreview.unsupportedBodySuffix')}
                  </p>
                  <button
                    onClick={handleDownload}
                    disabled={downloading}
                    className="w-full py-3 px-5 text-sm font-semibold text-white bg-brand hover:bg-blue-700 rounded-xl transition flex items-center justify-center space-x-2 shadow-sm"
                  >
                    <Download className="h-4 w-4" />
                    <span>{downloading ? t('docPreview.preparingDownload') : t('docPreview.downloadFileBtn')}</span>
                  </button>
                </div>
              )}
            </>
          ) : null}
        </div>

        <div className="flex items-center justify-between px-5 py-3 border-t border-slate-100 bg-white">
          <div className="text-xs text-slate-400">
            {previewData?.url && (
              <a
                href={previewData.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center space-x-1 text-blue-600 hover:underline"
              >
                <span>{t('docPreview.openInNewTab')}</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>

          <div className="flex items-center space-x-2">
            <button
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-600 hover:text-slate-800 hover:bg-slate-100 rounded-xl transition"
            >
              {t('docPreview.close')}
            </button>
            <button
              onClick={handleDownload}
              disabled={downloading || !previewData?.url}
              className="px-4 py-2 text-sm font-semibold text-white bg-brand hover:bg-blue-700 rounded-xl transition flex items-center space-x-1.5 shadow-sm disabled:opacity-50"
            >
              <Download className="h-4 w-4" />
              <span>{downloading ? t('docPreview.downloading') : t('docPreview.download')}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
