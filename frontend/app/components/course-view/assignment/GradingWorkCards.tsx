"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Clock, Download, FileText, Loader2, Paperclip } from "lucide-react";
import type { AssignmentDto } from "@/lib/types/assignment";
import type { SubmissionDto, SubmissionFileDto } from "@/lib/types/submission";
import { fetchResourcePreview, triggerResourceDownload } from "@/lib/api/resource-api";
import { formatDateTime, formatScore } from "@/lib/assignment-utils";
import { fileTypeLabel } from "@/lib/lesson-types";
import { formatFileSize } from "@/lib/format-number";
import { toast } from "@/components/ui/Toast";
import { Spinner } from "@/components/ui";
import RichContent from "@/components/content/RichContent";
import InlineOfficePreview, { officeKindOf } from "@/components/resource/InlineOfficePreview";
import { translate, useI18n } from "@/lib/i18n";
import { Card } from "./assignment-ui";

/** NC-C3: phần bài làm của trang chấm (thẻ học viên, bài làm văn bản, tệp đính kèm xem trực tiếp) */

const isInlinePreviewable = (mime: string) =>
  mime === "application/pdf" || mime.startsWith("image/") || mime.startsWith("video/") || mime.startsWith("audio/");

function InlineFile({ file }: { file: SubmissionFileDto }) {
  const { t } = useI18n();
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    fetchResourcePreview(file.id)
      .then((r) => active && setUrl(r.url))
      .catch((err) => active && setError((err as Error)?.message || translate("gradingView.fileLoadFailed")));
    return () => {
      active = false;
    };
  }, [file.id]);

  if (error) return <p className="m-5 rounded-xl bg-warning-soft p-4 text-[13.5px] text-amber-800">{error}</p>;
  if (!url)
    return (
      <div className="grid h-[60vh] place-items-center">
        <Spinner size="lg" label={t("gradingView.attachmentCard")} />
      </div>
    );
  const mime = file.mimeType;
  if (mime.startsWith("image/")) {
    // eslint-disable-next-line @next/next/no-img-element -- signed URL ngoài
    return <img src={url} alt={file.fileName} className="mx-auto max-h-[75vh] rounded-xl" />;
  }
  // Bài nộp của học viên không kèm phụ đề — thêm track rỗng để trình đọc màn hình biết không có phụ đề
  if (mime.startsWith("video/"))
    return (
      <video src={url} controls className="w-full rounded-xl bg-black" aria-label={file.fileName}>
        <track kind="captions" />
      </video>
    );
  if (mime.startsWith("audio/"))
    return (
      <audio src={url} controls className="m-5 w-[calc(100%-2.5rem)]" aria-label={file.fileName}>
        <track kind="captions" />
      </audio>
    );
  return <iframe src={url} title={file.fileName} className="h-[75vh] w-full rounded-xl" />;
}

export default function GradingWorkCards({ assignment, submission }: { assignment: AssignmentDto; submission: SubmissionDto }) {
  const { t } = useI18n();
  const [downloading, setDownloading] = useState(false);
  const file = submission.file;
  const maxScore = Number(assignment.maxScore);

  return (
    <div className="min-w-0 space-y-5">
      <Card>
        <div className="flex flex-wrap items-center gap-3 px-5 py-4">
          {/* eslint-disable-next-line @next/next/no-img-element -- avatar từ Cloudinary / ảnh tĩnh */}
          <img src={submission.student.avatarUrl || "/images/student.webp"} alt="" className="h-11 w-11 shrink-0 rounded-full object-cover ring-2 ring-slate-100" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[15px] font-bold text-slate-900">{submission.student.fullName}</p>
            <p className="truncate text-[12.5px] text-muted">{submission.student.email}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1 font-medium text-slate-700">
              <Clock className="h-3.5 w-3.5" aria-hidden /> {formatDateTime(submission.submittedAt)}
            </span>
            {submission.isLate && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-danger-soft px-2.5 py-1 font-semibold text-danger">
                <AlertTriangle className="h-3.5 w-3.5" aria-hidden /> {t("gradingView.lateBadge")}
              </span>
            )}
            {submission.status === "GRADED" && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-sky-50 px-2.5 py-1 font-semibold text-sky-700">
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />{" "}
                {t("gradingView.gradedBadge", { score: formatScore(submission.score), max: formatScore(maxScore) })}
              </span>
            )}
          </div>
        </div>
      </Card>

      {(assignment.allowTextSubmission || submission.content) && (
        <Card title={t("gradingView.textWorkCard")} icon={FileText}>
          {submission.content ? (
            <RichContent html={submission.content} className="px-6 py-5 !text-[15px] !leading-[1.75]" />
          ) : (
            <p className="px-5 py-6 text-[13.5px] italic text-slate-500">{t("gradingView.noTextWork")}</p>
          )}
        </Card>
      )}

      {(assignment.allowFileSubmission || file) && (
        <Card
          title={t("gradingView.attachmentCard")}
          icon={Paperclip}
          aside={
            file && (
              <button
                type="button"
                disabled={downloading}
                onClick={async () => {
                  setDownloading(true);
                  await triggerResourceDownload(file.id, file.fileName).catch(() =>
                    toast.error(t("gradingView.downloadErrorTitle"), t("gradingView.tryLater")),
                  );
                  setDownloading(false);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-white px-3 py-1.5 text-[12.5px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
              >
                {downloading ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Download className="h-3.5 w-3.5" aria-hidden />}
                {t("gradingView.downloadBtn")}
              </button>
            )
          }
        >
          {!file ? (
            <p className="px-5 py-6 text-[13.5px] italic text-slate-500">{t("gradingView.noAttachment")}</p>
          ) : (
            <>
              <div className="flex items-center gap-3 border-b border-slate-100 px-5 py-3">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-brand-soft text-brand">
                  <FileText className="h-4.5 w-4.5" aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13.5px] font-semibold text-slate-800">{file.fileName}</span>
                  <span className="text-[11.5px] text-muted">
                    {fileTypeLabel(file.fileName, file.mimeType)} · {formatFileSize(file.fileSizeBytes)}
                  </span>
                </span>
              </div>
              {isInlinePreviewable(file.mimeType) ? (
                <div className="bg-slate-50 p-2">
                  <InlineFile key={file.id} file={file} />
                </div>
              ) : officeKindOf(file.mimeType, file.fileName) ? (
                <InlineOfficePreview key={file.id} resourceId={file.id} fileName={file.fileName} mimeType={file.mimeType} />
              ) : (
                <p className="px-5 py-4 text-[13px] text-muted">{t("gradingView.previewUnsupported")}</p>
              )}
            </>
          )}
        </Card>
      )}
    </div>
  );
}
