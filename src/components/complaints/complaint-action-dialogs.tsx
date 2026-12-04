"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { CheckCircle2, NotebookPen, UserRound } from "lucide-react";
import { useForm } from "react-hook-form";

import {
  CompactActionDialogBody,
  CompactActionDialogContent,
  CompactActionDialogFooter,
  CompactActionDialogHeader,
} from "@/components/forms/compact-action-dialog";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useFeedback } from "@/components/app-shell/feedback-provider";
import { normalizeApiError } from "@/lib/api/axios";
import {
  useAddComplaintNoteMutation,
  useAssignComplaintMutation,
  useCloseComplaintMutation,
} from "@/lib/complaints/hooks/use-complaints";
import { complaintCloseSchema, complaintNoteSchema } from "@/lib/complaints/schemas/complaint.schema";
import type { Complaint } from "@/lib/complaints/types";
import { useTranslation } from "@/lib/i18n";

type CloseDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  complaint: Complaint | null;
};

export function ComplaintCloseDialog({ open, onOpenChange, complaint }: CloseDialogProps) {
  const { t } = useTranslation();
  const { notifySuccess, notifyError } = useFeedback();
  const close = useCloseComplaintMutation();
  const form = useForm<{ resolution: string }>({
    resolver: zodResolver(complaintCloseSchema),
    defaultValues: { resolution: "" },
  });

  const onSubmit = form.handleSubmit(async (values) => {
    if (!complaint) return;
    try {
      await close.mutateAsync({
        id: complaint.id,
        version: complaint.version,
        payload: { resolution: values.resolution.trim() },
      });
      notifySuccess(t("complaints.toast.closed"));
      onOpenChange(false);
      form.reset({ resolution: "" });
    } catch (error) {
      notifyError(normalizeApiError(error).message || t("complaints.errors.closeFailed"));
    }
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <CompactActionDialogContent className="sm:max-w-lg">
        <form onSubmit={onSubmit}>
          <CompactActionDialogHeader
            icon={CheckCircle2}
            title={t("complaints.form.titleClose")}
            description={t("complaints.form.descriptionClose")}
          />
          <CompactActionDialogBody className="space-y-2">
            <Label htmlFor="complaint-resolution">{t("complaints.form.resolution")}</Label>
            <Textarea
              id="complaint-resolution"
              rows={4}
              aria-invalid={Boolean(form.formState.errors.resolution)}
              aria-describedby={
                form.formState.errors.resolution ? "complaint-resolution-error" : undefined
              }
              {...form.register("resolution")}
            />
            {form.formState.errors.resolution ? (
              <p id="complaint-resolution-error" className="text-sm text-destructive">
                {t(form.formState.errors.resolution.message!)}
              </p>
            ) : null}
          </CompactActionDialogBody>
          <CompactActionDialogFooter
            onCancel={() => onOpenChange(false)}
            submitLabel={t("complaints.actions.close")}
            submitType="submit"
            isSubmitting={close.isPending}
          />
        </form>
      </CompactActionDialogContent>
    </Dialog>
  );
}

type AssignDialogProps = CloseDialogProps;

export function ComplaintAssignDialog({ open, onOpenChange, complaint }: AssignDialogProps) {
  const { t } = useTranslation();
  const { notifySuccess, notifyError } = useFeedback();
  const assign = useAssignComplaintMutation();
  const form = useForm<{ assignedToId: string }>({
    defaultValues: { assignedToId: complaint?.assignedTo?.id?.toString() ?? "" },
  });

  const onSubmit = form.handleSubmit(async (values) => {
    if (!complaint) return;
    try {
      await assign.mutateAsync({
        id: complaint.id,
        version: complaint.version,
        payload: {
          assignedToId: values.assignedToId.trim() ? Number(values.assignedToId) : null,
        },
      });
      notifySuccess(t("complaints.toast.assigned"));
      onOpenChange(false);
    } catch (error) {
      notifyError(normalizeApiError(error).message || t("complaints.errors.assignFailed"));
    }
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <CompactActionDialogContent className="sm:max-w-lg">
        <form onSubmit={onSubmit}>
          <CompactActionDialogHeader
            icon={UserRound}
            title={t("complaints.form.titleAssign")}
            description={t("complaints.form.descriptionAssign")}
          />
          <CompactActionDialogBody className="space-y-2">
            <Label htmlFor="complaint-assignee">{t("complaints.form.assignee")}</Label>
            <Input
              id="complaint-assignee"
              placeholder={t("complaints.form.assigneeNone")}
              {...form.register("assignedToId")}
            />
          </CompactActionDialogBody>
          <CompactActionDialogFooter
            onCancel={() => onOpenChange(false)}
            submitLabel={t("complaints.actions.assign")}
            submitType="submit"
            isSubmitting={assign.isPending}
          />
        </form>
      </CompactActionDialogContent>
    </Dialog>
  );
}

type NoteDialogProps = CloseDialogProps;

export function ComplaintNoteDialog({ open, onOpenChange, complaint }: NoteDialogProps) {
  const { t } = useTranslation();
  const { notifySuccess, notifyError } = useFeedback();
  const addNote = useAddComplaintNoteMutation();
  const form = useForm<{ note: string }>({
    resolver: zodResolver(complaintNoteSchema),
    defaultValues: { note: "" },
  });

  const onSubmit = form.handleSubmit(async (values) => {
    if (!complaint) return;
    try {
      await addNote.mutateAsync({
        id: complaint.id,
        version: complaint.version,
        payload: { note: values.note.trim() },
      });
      notifySuccess(t("complaints.toast.noteAdded"));
      onOpenChange(false);
      form.reset({ note: "" });
    } catch (error) {
      notifyError(normalizeApiError(error).message || t("complaints.errors.noteFailed"));
    }
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <CompactActionDialogContent className="sm:max-w-lg">
        <form onSubmit={onSubmit}>
          <CompactActionDialogHeader
            icon={NotebookPen}
            title={t("complaints.form.titleNote")}
            description={t("complaints.form.descriptionNote")}
          />
          <CompactActionDialogBody className="space-y-2">
            <Label htmlFor="complaint-note">{t("complaints.form.note")}</Label>
            <Textarea
              id="complaint-note"
              rows={4}
              aria-invalid={Boolean(form.formState.errors.note)}
              aria-describedby={form.formState.errors.note ? "complaint-note-error" : undefined}
              {...form.register("note")}
            />
            {form.formState.errors.note ? (
              <p id="complaint-note-error" className="text-sm text-destructive">
                {t(form.formState.errors.note.message!)}
              </p>
            ) : null}
          </CompactActionDialogBody>
          <CompactActionDialogFooter
            onCancel={() => onOpenChange(false)}
            submitLabel={t("complaints.actions.addNote")}
            submitType="submit"
            isSubmitting={addNote.isPending}
          />
        </form>
      </CompactActionDialogContent>
    </Dialog>
  );
}
