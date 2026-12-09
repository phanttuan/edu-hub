"use client";

import { useEffect, useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { RotateCcw, Search, UserX } from "lucide-react";
import type { CourseMemberDto, CourseMemberStatusFilter } from "@/lib/types/course";
import { fetchCourseMembers, removeCourseMember, restoreCourseMember } from "@/lib/api/course-api";
import { ConfirmDialog, Pagination, Spinner, Table, Td, Th, Tr, cn } from "@/components/ui";
import { toast } from "@/components/ui/Toast";
import { queryKeys } from "@/lib/query/keys";
import { formatDate } from "@/lib/format-date";
import { useI18n } from "@/lib/i18n";
import MemberProfileDialog, { MemberAvatar, type ViewedMember } from "./MemberProfileDialog";

const PAGE_SIZE = 20;
const SEARCH_DEBOUNCE_MS = 300;

function StatusDot({ removed = false, label }: { removed?: boolean; label: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-medium",
        removed ? "bg-danger-soft text-red-700" : "bg-success-soft text-emerald-700",
      )}
    >
      <span className={cn("h-1.5 w-1.5 rounded-full", removed ? "bg-danger" : "bg-success")} aria-hidden />
      {label}
    </span>
  );
}

/**
 * Tab "Thành viên" (NC-A2): phân trang + tìm kiếm ở máy chủ, chủ khóa học xem thêm danh sách học viên đã gỡ
 * (`status=REMOVED`) để khôi phục. Dữ liệu qua TanStack Query (`queryKeys.course.members`).
 */
export default function MembersTab({
  courseId,
  isCourseOwner,
  isArchived,
  courseCreatedAt,
}: {
  courseId: string;
  isCourseOwner: boolean;
  isArchived: boolean;
  courseCreatedAt?: string | null;
}) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<CourseMemberStatusFilter>("ACTIVE");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [viewing, setViewing] = useState<ViewedMember | null>(null);
  const [removing, setRemoving] = useState<CourseMemberDto | null>(null);
  const [removingBusy, setRemovingBusy] = useState(false);
  const [restoringId, setRestoringId] = useState<string | null>(null);

  // Gõ tìm kiếm → chờ người dùng dừng gõ rồi mới gọi máy chủ, quay về trang 1
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const params = { page, limit: PAGE_SIZE, search: search || undefined, status };
  const { data, error, isPending, isFetching, refetch } = useQuery({
    queryKey: queryKeys.course.members(courseId, params),
    queryFn: ({ signal }) => fetchCourseMembers(courseId, params, signal),
    placeholderData: keepPreviousData,
  });

  const invalidateMembers = () => queryClient.invalidateQueries({ queryKey: queryKeys.course.allMembers(courseId) });

  const changeStatus = (next: CourseMemberStatusFilter) => {
    setStatus(next);
    setPage(1);
  };

  const confirmRemove = async () => {
    if (!removing) return;
    setRemovingBusy(true);
    try {
      const res = await removeCourseMember(courseId, removing.id);
      toast.success(res.message || t("courseDetail.toastRemovedMember", { name: removing.fullName }));
      setRemoving(null);
      await invalidateMembers();
    } catch (err) {
      toast.error((err as Error)?.message || t("courseDetail.errRemoveMember"));
    } finally {
      setRemovingBusy(false);
    }
  };

  const restore = async (student: CourseMemberDto) => {
    setRestoringId(student.id);
    try {
      const res = await restoreCourseMember(courseId, student.id);
      toast.success(res.message || t("courseDetail.toastRestoredMember", { name: student.fullName }));
      await invalidateMembers();
    } catch (err) {
      toast.error((err as Error)?.message || t("courseDetail.errRestoreMember"));
    } finally {
      setRestoringId(null);
    }
  };

  const showingRemoved = status === "REMOVED";
  const owner = data?.owner;
  const ownerMatches = !!owner && (!search || owner.fullName.toLowerCase().includes(search.toLowerCase()));
  const showOwner = !showingRemoved && page === 1 && ownerMatches;
  const items = data?.items ?? [];
  const colCount = isCourseOwner ? 5 : 4;
  const totalActive = (data?.meta.total ?? 0) + (owner && !search ? 1 : 0);

  return (
    <div className="rounded-xl border border-slate-200/90 bg-white p-6 shadow-xs">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-slate-900">{t("courseDetail.membersHeading")}</h3>
          <p className="mt-1 text-xs text-slate-600">{t("courseDetail.membersDesc")}</p>
        </div>
        {data && !showingRemoved && !search && (
          <div className="text-xs font-semibold text-slate-600">{t("courseDetail.totalMembers", { count: totalActive })}</div>
        )}
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        {isCourseOwner ? (
          <div className="inline-flex rounded-lg border border-line bg-slate-50 p-0.5 text-[13px] font-semibold" role="group" aria-label={t("courseDetail.memberFilterAria")}>
            {(["ACTIVE", "REMOVED"] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={status === value}
                onClick={() => changeStatus(value)}
                className={cn(
                  "rounded-md px-3 py-1.5 transition focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand/20",
                  status === value ? "bg-white text-brand shadow-xs" : "text-slate-600 hover:text-slate-900",
                )}
              >
                {value === "ACTIVE"
                  ? t("courseDetail.memberFilterActive")
                  : t("courseDetail.memberFilterRemoved", { count: data?.removedCount ?? 0 })}
              </button>
            ))}
          </div>
        ) : (
          <span />
        )}
        <div className="relative w-full max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" aria-hidden />
          <input
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            aria-label={t("courseDetail.memberSearchAria")}
            placeholder={isCourseOwner ? t("courseDetail.memberSearchOwnerPlaceholder") : t("courseDetail.memberSearchPlaceholder")}
            className="h-9 w-full rounded-lg border border-slate-300 pl-9 pr-3 text-[13.5px] outline-none focus:border-brand focus:ring-4 focus:ring-brand/15"
          />
        </div>
      </div>

      <div className="mt-4 overflow-x-auto rounded-xl border border-slate-200" aria-busy={isFetching}>
        <Table caption={showingRemoved ? t("courseDetail.removedMembersCaption") : t("courseDetail.membersHeading")}>
          <thead>
            <tr>
              <Th>{t("courseDetail.colMember")}</Th>
              <Th align="center">{t("courseDetail.colRole")}</Th>
              <Th align="center">{t("courseDetail.colJoined")}</Th>
              <Th align="center">{t("courseDetail.colStatus")}</Th>
              {isCourseOwner && <Th align="center">{t("courseDetail.colAction")}</Th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {isPending ? (
              <tr>
                <td colSpan={colCount} className="px-4 py-8 text-center">
                  <Spinner label={t("courseDetail.loadingMembers")} />
                </td>
              </tr>
            ) : error && !data ? (
              <tr>
                <td colSpan={colCount} className="px-4 py-6 text-center text-sm">
                  <p className="text-danger">{(error as Error).message || t("courseDetail.errLoadMembers")}</p>
                  <button
                    type="button"
                    onClick={() => void refetch()}
                    className="mt-2 rounded-lg px-3 py-1.5 text-[13px] font-semibold text-brand hover:bg-brand-soft"
                  >
                    {t("courseDetail.retry")}
                  </button>
                </td>
              </tr>
            ) : (
              <>
                {showOwner && owner && (
                  <Tr>
                    <Td>
                      <MemberButton member={owner} tone="brand" onOpen={() => setViewing({ ...owner, roleKind: "TEACHER" })} />
                    </Td>
                    <Td align="center">
                      <span className="inline-flex items-center whitespace-nowrap rounded-md bg-brand-soft px-2.5 py-0.5 text-xs font-semibold text-brand">
                        {t("courseDetail.roleTeacher")}
                      </span>
                    </Td>
                    <Td align="center" className="text-xs text-slate-600">{formatDate(courseCreatedAt, t("courseDetail.dateNotUpdated"))}</Td>
                    <Td align="center">
                      <StatusDot label={t("courseDetail.statusActive")} />
                    </Td>
                    {isCourseOwner && (
                      <Td align="center" className="text-xs italic text-slate-600">
                        {t("courseDetail.ownerNote")}
                      </Td>
                    )}
                  </Tr>
                )}

                {items.map((s) => (
                  <Tr key={s.id} className={showingRemoved ? "bg-slate-50/40" : undefined}>
                    <Td>
                      {showingRemoved ? (
                        <div className="flex items-center gap-3 opacity-80">
                          <MemberAvatar member={s} />
                          <div>
                            <p className="font-semibold text-slate-700">{s.fullName}</p>
                            {s.email && <p className="text-xs text-slate-600">{s.email}</p>}
                          </div>
                        </div>
                      ) : (
                        <MemberButton member={s} onOpen={() => setViewing({ ...s, roleKind: "STUDENT" })} />
                      )}
                    </Td>
                    <Td align="center">
                      <span className="inline-flex items-center whitespace-nowrap rounded-md bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                        {t("courseDetail.roleStudent")}
                      </span>
                    </Td>
                    <Td align="center" className="text-xs text-slate-600">
                      {showingRemoved
                        ? t("courseDetail.removedOn", { date: formatDate(s.removedAt, t("courseDetail.dateNotUpdated")) })
                        : formatDate(s.joinedAt, t("courseDetail.dateNotUpdated"))}
                    </Td>
                    <Td align="center">
                      <StatusDot
                        removed={showingRemoved}
                        label={showingRemoved ? t("courseDetail.statusRemoved") : t("courseDetail.statusActive")}
                      />
                    </Td>
                    {isCourseOwner && (
                      <Td align="center">
                        {showingRemoved ? (
                          <button
                            type="button"
                            onClick={() => void restore(s)}
                            disabled={restoringId === s.id || isArchived}
                            className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold text-brand transition hover:bg-brand-soft disabled:cursor-not-allowed disabled:opacity-50"
                            title={isArchived ? t("courseDetail.archivedReadOnlyTitle") : t("courseDetail.restoreStudentTitle", { name: s.fullName })}
                          >
                            <RotateCcw className="h-3.5 w-3.5" aria-hidden />
                            {restoringId === s.id ? t("courseDetail.restoring") : t("courseDetail.restoreBtn")}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setRemoving(s)}
                            className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold text-danger transition hover:bg-danger-soft disabled:cursor-not-allowed disabled:opacity-50"
                            title={t("courseDetail.removeStudentTitle", { name: s.fullName })}
                          >
                            <UserX className="h-3.5 w-3.5" aria-hidden /> {t("courseDetail.removeBtn")}
                          </button>
                        )}
                      </Td>
                    )}
                  </Tr>
                ))}

                {items.length === 0 && !showOwner && (
                  <tr>
                    <td colSpan={colCount} className="px-4 py-8 text-center text-sm text-slate-600">
                      {search
                        ? t("courseDetail.noMembersMatch", { query: search })
                        : showingRemoved
                          ? t("courseDetail.noRemovedMembers")
                          : t("courseDetail.noMembers")}
                    </td>
                  </tr>
                )}
              </>
            )}
          </tbody>
        </Table>
      </div>

      {data && data.meta.totalPages > 1 && (
        <div className="mt-3">
          <Pagination meta={data.meta} onPageChange={setPage} disabled={isFetching} />
        </div>
      )}

      <MemberProfileDialog member={viewing} fallbackJoinedAt={courseCreatedAt} onClose={() => setViewing(null)} />

      <ConfirmDialog
        open={!!removing}
        tone="danger"
        loading={removingBusy}
        title={t("courseDetail.confirmRemoveHeading")}
        message={
          removing && (
            <>
              {t("courseDetail.confirmRemovePrefix")} <strong className="font-semibold text-slate-900">{removing.fullName}</strong>
              {removing.email && <> ({removing.email})</>} {t("courseDetail.confirmRemoveSuffix")}
              <span className="mt-3 block rounded-xl border border-amber-200 bg-warning-soft p-3 text-xs leading-relaxed text-amber-800">
                <strong>{t("courseDetail.confirmRemoveNoteStrong")}</strong> {t("courseDetail.confirmRemoveNoteBody")}
              </span>
            </>
          )
        }
        confirmText={t("courseDetail.confirmRemoveBtn")}
        onConfirm={() => void confirmRemove()}
        onCancel={() => !removingBusy && setRemoving(null)}
      />
    </div>
  );
}

function MemberButton({ member, tone, onOpen }: { member: CourseMemberDto; tone?: "brand"; onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen} className="group flex items-center gap-3 text-left">
      <MemberAvatar member={member} tone={tone} />
      <div>
        <p className="font-semibold text-slate-900 underline-offset-2 transition group-hover:text-brand group-hover:underline">{member.fullName}</p>
        {member.email && <p className="text-xs text-slate-600">{member.email}</p>}
      </div>
    </button>
  );
}
