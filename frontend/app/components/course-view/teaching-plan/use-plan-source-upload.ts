"use client";

import { useCallback, useRef, useState } from "react";
import { directUpload } from "@/lib/upload";
import { stagePlanFiles, stagePlanUploads } from "@/lib/api/teaching-plan-api";
import type { StagedPlanFile } from "@/lib/types/teaching-plan";
import type { PlanUploadState } from "./PlanItemEditor";

/**
 * NC-A8: tải tệp nguồn của một mục (học liệu dạng tệp / thư mục) thẳng lên kho rồi gửi `uploadIds` cho máy chủ giữ làm tệp chờ.
 * Máy chủ chưa bật tải thẳng (`mode: "multipart"`) → gửi các tệp còn lại qua máy chủ như cũ.
 * Hủy giữa chừng → promise bị từ chối với AbortError.
 */
export function usePlanSourceUpload(courseId: string) {
  const [upload, setUpload] = useState<PlanUploadState | null>(null);
  const controller = useRef<AbortController | null>(null);

  const stage = useCallback(
    async (clientKey: string, files: File[]): Promise<StagedPlanFile[]> => {
      const abort = new AbortController();
      controller.current = abort;
      try {
        const uploadIds: string[] = [];
        let viaServer: File[] = [];
        for (let i = 0; i < files.length; i++) {
          const file = files[i];
          setUpload({ fileName: file.name, loaded: 0, total: file.size, retrying: false });
          const result = await directUpload(
            file,
            { purpose: "teaching-plan-source" },
            {
              signal: abort.signal,
              onProgress: ({ loaded, total }) => setUpload({ fileName: file.name, loaded, total, retrying: false }),
              onRetry: () => setUpload((prev) => (prev ? { ...prev, retrying: true } : prev)),
            },
          );
          if (result.mode === "multipart") {
            viaServer = files.slice(i);
            break;
          }
          uploadIds.push(result.uploadId);
        }
        const staged: StagedPlanFile[] = [];
        if (uploadIds.length) staged.push(...(await stagePlanUploads(courseId, clientKey, uploadIds)));
        if (viaServer.length) staged.push(...(await stagePlanFiles(courseId, clientKey, viaServer)));
        return staged;
      } finally {
        if (controller.current === abort) controller.current = null;
        setUpload(null);
      }
    },
    [courseId],
  );

  const cancel = useCallback(() => controller.current?.abort(), []);

  return { upload, stage, cancel };
}
