"use client";

import { useState } from "react";
import { MessageSquareWarning } from "lucide-react";

import {
  ComplaintAssignDialog,
  ComplaintCloseDialog,
  ComplaintNoteDialog,
} from "@/components/complaints/complaint-action-dialogs";
import {
  RecordViewSheet,
  RecordViewSheetBody,
  RecordViewSheetContent,
  RecordViewSheetDetailRow,
  RecordViewSheetHeader,
  RecordViewSheetSection,
} from "@/components/app-shell/record-view-sheet";
import { Button } from "@/components/ui/button";
import { useFeedback } from "@/components/app-shell/feedback-provider";
import { normalizeApiError } from "@/lib/api/axios";
import { fetchComplaintDocumentLink } from "@/lib/complaints/api/complaints-api";
import { complaintComplainantLabel, complaintIsOpen } from "@/lib/complaints/display";
import {
  useComplaint,
  useComplaintAccess,
  useReopenComplaintMutation,
  useUploadComplaintDocumentMutation,
} from "@/lib/complaints/hooks/use-complaints";
import type { Complaint } from "@/lib/complaints/types";
import { useTranslation } from "@/lib/i18n";

type ComplaintViewSheetProps = {
  complaintId: string | null;
  placeholder?: Complaint;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

export function ComplaintViewSheet({
  complaintId,
  placeholder,
  open,
  onOpenChange,
}: ComplaintViewSheetProps) {
  const { t } = useTranslation();
  const { notifySuccess, notifyError } = useFeedback();
  const access = useComplaintAccess();
  const query = useComplaint(complaintId, placeholder);
  const complaint = query.data ?? placeholder ?? null;
  const reopen = useReopenComplaintMutation();
  const upload = useUploadComplaintDocumentMutation();
  const [closeOpen, setCloseOpen] = useState(false);
  const [assignOpen, setAssignOpen] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);
  const isOpen = complaint ? complaintIsOpen(complaint) : false;

  return (
    <>
      <RecordViewSheet open={open} onOpenChange={onOpenChange} scrollResetKey={complaintId}>
        <RecordViewSheetContent>
          <RecordViewSheetHeader
            icon={MessageSquareWarning}
            eyebrow={t("complaints.title")}
            title={complaint?.subject ?? t("complaints.title")}
          />
          <RecordViewSheetBody>
            {query.isLoading && !complaint ? (
              <p className="px-6 py-12 text-sm text-muted-foreground">{t("complaints.loading")}</p>
            ) : query.isError && !complaint ? (
              <p className="border-b px-6 py-3 text-sm text-destructive">
                {t("complaints.errors.loadFailed")}
              </p>
            ) : complaint ? (
              <div className="space-y-4">
                <div className="flex flex-wrap gap-2 px-6 pt-2">
                  {isOpen && access.canClose && !complaint.historyBlocked ? (
                    <Button type="button" variant="outline" onClick={() => setCloseOpen(true)}>
                      {t("complaints.actions.close")}
                    </Button>
                  ) : null}
                  {!isOpen && access.canReopen && !complaint.historyBlocked ? (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={reopen.isPending}
                      onClick={async () => {
                        try {
                          await reopen.mutateAsync({
                            id: complaint.id,
                            version: complaint.version,
                          });
                          notifySuccess(t("complaints.toast.reopened"));
                        } catch (error) {
                          notifyError(
                            normalizeApiError(error).message ||
                              t("complaints.errors.reopenFailed")
                          );
                        }
                      }}
                    >
                      {t("complaints.actions.reopen")}
                    </Button>
                  ) : null}
                  {isOpen && access.canAssign ? (
                    <Button type="button" variant="outline" onClick={() => setAssignOpen(true)}>
                      {t("complaints.actions.assign")}
                    </Button>
                  ) : null}
                  {isOpen && access.canUpdate && !complaint.historyBlocked ? (
                    <Button type="button" variant="outline" onClick={() => setNoteOpen(true)}>
                      {t("complaints.actions.addNote")}
                    </Button>
                  ) : null}
                  {isOpen && access.canUpdate ? (
                    <Button type="button" variant="outline" asChild>
                      <label className="cursor-pointer">
                        {t("complaints.actions.upload")}
                        <input
                          type="file"
                          className="hidden"
                          onChange={async (event) => {
                            const file = event.target.files?.[0];
                            event.target.value = "";
                            if (!file) return;
                            try {
                              await upload.mutateAsync({
                                id: complaint.id,
                                version: complaint.version,
                                file,
                              });
                              notifySuccess(t("complaints.toast.uploaded"));
                            } catch (error) {
                              notifyError(
                                normalizeApiError(error).message ||
                                  t("complaints.errors.uploadFailed")
                              );
                            }
                          }}
                        />
                      </label>
                    </Button>
                  ) : null}
                </div>

                <RecordViewSheetSection title={t("complaints.detail.overview")}>
                  <p className="mb-3 whitespace-pre-wrap text-sm">{complaint.description}</p>
                  <RecordViewSheetDetailRow
                    label={t("complaints.columns.status")}
                    value={t(`complaints.status.${isOpen ? "open" : "closed"}`)}
                  />
                  <RecordViewSheetDetailRow
                    label={t("complaints.columns.complainant")}
                    value={`${t(`complaints.complainantType.${complaint.complainantType}`)} · ${complaintComplainantLabel(complaint)}`}
                  />
                  <RecordViewSheetDetailRow
                    label={t("complaints.columns.assignee")}
                    value={complaint.assignedTo?.name ?? t("complaints.form.assigneeNone")}
                  />
                  {complaint.resolution ? (
                    <RecordViewSheetDetailRow
                      label={t("complaints.detail.resolution")}
                      value={complaint.resolution}
                      layout="stacked"
                    />
                  ) : null}
                </RecordViewSheetSection>

                <RecordViewSheetSection title={t("complaints.detail.references")}>
                  {!complaint.references.length ? (
                    <p className="text-sm text-muted-foreground">
                      {t("complaints.detail.noReferences")}
                    </p>
                  ) : (
                    <ul className="space-y-1 text-sm">
                      {complaint.references.map((ref) => (
                        <li key={`${ref.entityType}:${ref.entityId}`}>
                          {t(`complaints.entity.${ref.entityType}`)} · {ref.entityId}
                        </li>
                      ))}
                    </ul>
                  )}
                </RecordViewSheetSection>

                <RecordViewSheetSection title={t("complaints.detail.documents")}>
                  {!complaint.documents.length ? (
                    <p className="text-sm text-muted-foreground">
                      {t("complaints.detail.noDocuments")}
                    </p>
                  ) : (
                    <ul className="space-y-2">
                      {complaint.documents.map((doc) => (
                        <li
                          key={doc.id}
                          className="flex items-center justify-between gap-3 text-sm"
                        >
                          <span className="truncate">{doc.fileName}</span>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={async () => {
                              try {
                                const link = await fetchComplaintDocumentLink(
                                  complaint.id,
                                  doc.id,
                                  true
                                );
                                window.open(link.url, "_blank", "noopener,noreferrer");
                              } catch (error) {
                                notifyError(normalizeApiError(error).message);
                              }
                            }}
                          >
                            {t("complaints.actions.download")}
                          </Button>
                        </li>
                      ))}
                    </ul>
                  )}
                </RecordViewSheetSection>

                <RecordViewSheetSection title={t("complaints.detail.activity")}>
                  {complaint.historyBlocked ? (
                    <p className="text-sm text-muted-foreground">
                      {t("complaints.detail.historyBlocked")}
                    </p>
                  ) : !complaint.activity?.length ? (
                    <p className="text-sm text-muted-foreground">
                      {t("complaints.detail.noActivity")}
                    </p>
                  ) : (
                    <ul className="space-y-3">
                      {complaint.activity.map((entry) => (
                        <li key={entry.id} className="rounded-md border px-3 py-2 text-sm">
                          <p className="font-medium">{t(`complaints.activity.${entry.type}`)}</p>
                          {entry.note ? (
                            <p className="whitespace-pre-wrap text-muted-foreground">
                              {entry.note}
                            </p>
                          ) : null}
                          <p className="text-xs text-muted-foreground">{entry.createdAt}</p>
                        </li>
                      ))}
                    </ul>
                  )}
                </RecordViewSheetSection>
              </div>
            ) : null}
          </RecordViewSheetBody>
        </RecordViewSheetContent>
      </RecordViewSheet>

      <ComplaintCloseDialog open={closeOpen} onOpenChange={setCloseOpen} complaint={complaint} />
      <ComplaintAssignDialog open={assignOpen} onOpenChange={setAssignOpen} complaint={complaint} />
      <ComplaintNoteDialog open={noteOpen} onOpenChange={setNoteOpen} complaint={complaint} />
    </>
  );
}
