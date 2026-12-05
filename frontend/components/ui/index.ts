/**
 * NC-C2: bộ thành phần giao diện dùng chung — `import { Button, Dialog, … } from "@/components/ui"`.
 * Màu / bo góc lấy từ biến thiết kế trong `app/globals.css` (@theme): brand, ai, danger, success, warning, line, muted…
 */
export { Button, buttonClass, type ButtonProps, type ButtonSize, type ButtonVariant } from "./Button";
export { Dialog, type DialogProps } from "./Dialog";
export { ConfirmDialog, ConfirmProvider, useConfirm, type ConfirmOptions, type ConfirmTone } from "./ConfirmDialog";
export { Tabs, TabPanel, tabPanelId, type TabItem, type TabsProps } from "./Tabs";
export { Table, Th, Td, Tr } from "./Table";
export { Pagination } from "./Pagination";
export { Spinner } from "./Spinner";
export { Skeleton, SkeletonList } from "./Skeleton";
export { EmptyState } from "./EmptyState";
export { default as ToastProvider, toast, useToast, type ToastItem, type ToastType } from "./Toast";
export { default as KebabMenu, type KebabMenuItem, type KebabMenuTone } from "./KebabMenu";
export { useDialogFocus } from "./useDialogFocus";
export { DateTimeInput, type DateTimeInputProps, type DateTimeInputType } from "./DateTimeInput";
export { cn } from "./cn";
