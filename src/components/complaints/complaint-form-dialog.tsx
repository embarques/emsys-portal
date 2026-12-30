"use client";

import { useEffect, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { MessageSquareWarning, Plus, Trash2 } from "lucide-react";
import { useFieldArray, useForm } from "react-hook-form";

import {
  CompactActionDialogBody,
  CompactActionDialogContent,
  CompactActionDialogFooter,
  CompactActionDialogHeader,
  compactActionDialogFormClassName,
} from "@/components/forms/compact-action-dialog";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { Textarea } from "@/components/ui/textarea";
import { ConfirmDeleteDialog } from "@/components/app-shell/confirm-delete-dialog";
import { useFeedback } from "@/components/app-shell/feedback-provider";
import { normalizeApiError } from "@/lib/api/axios";
import { useCreateComplaintMutation } from "@/lib/complaints/hooks/use-complaints";
import { complaintFormSchema } from "@/lib/complaints/schemas/complaint.schema";
import type { ComplaintEntityType, ComplaintFormValues } from "@/lib/complaints/types";
import { useTranslation } from "@/lib/i18n";

type ComplaintFormDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialReference?: { entityType: ComplaintEntityType; entityId: string } | null;
  onCreated?: (id: string) => void;
};

const emptyValues: ComplaintFormValues = {
  subject: "",
  description: "",
  complainantType: "other",
  complainantMode: "name",
  complainantCustomerId: "",
  complainantName: "",
  assignedToId: "",
  references: [],
};

export function ComplaintFormDialog({
  open,
  onOpenChange,
  initialReference,
  onCreated,
}: ComplaintFormDialogProps) {
  const { t } = useTranslation();
  const { notifySuccess, notifyError } = useFeedback();
  const create = useCreateComplaintMutation();
  const form = useForm<ComplaintFormValues>({
    resolver: zodResolver(complaintFormSchema),
    defaultValues: emptyValues,
  });
  const references = useFieldArray({ control: form.control, name: "references" });
  const [pendingDeleteIndex, setPendingDeleteIndex] = useState<number | null>(null);
  const mode = form.watch("complainantMode");

  useEffect(() => {
    if (!open) return;
    form.reset({
      ...emptyValues,
      references: initialReference
        ? [{ entityType: initialReference.entityType, entityId: initialReference.entityId }]
        : [],
    });
  }, [open, initialReference, form]);

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      const created = await create.mutateAsync({
        subject: values.subject.trim(),
        description: values.description.trim(),
        complainantType: values.complainantType,
        complainantCustomerId:
          values.complainantMode === "customer" ? values.complainantCustomerId.trim() : undefined,
        complainantName:
          values.complainantMode === "name" ? values.complainantName.trim() : undefined,
        assignedToId: values.assignedToId ? Number(values.assignedToId) : null,
        references: values.references
          .filter((ref) => ref.entityId.trim())
          .map((ref) => ({ entityType: ref.entityType, entityId: ref.entityId.trim() })),
      });
      notifySuccess(t("complaints.toast.created"));
      onOpenChange(false);
      onCreated?.(created.id);
    } catch (error) {
      notifyError(normalizeApiError(error).message || t("complaints.errors.createFailed"));
    }
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <CompactActionDialogContent className={`sm:max-w-lg ${compactActionDialogFormClassName}`}>
        <form onSubmit={onSubmit} className="flex min-h-0 flex-1 flex-col">
          <CompactActionDialogHeader
            icon={MessageSquareWarning}
            title={t("complaints.form.titleCreate")}
            description={t("complaints.form.descriptionCreate")}
          />
          <CompactActionDialogBody className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="complaint-subject">{t("complaints.form.subject")}</Label>
              <Input
                id="complaint-subject"
                aria-invalid={Boolean(form.formState.errors.subject)}
                aria-describedby={form.formState.errors.subject ? "complaint-subject-error" : undefined}
                {...form.register("subject")}
              />
              {form.formState.errors.subject ? (
                <p id="complaint-subject-error" className="text-sm text-destructive">
                  {t(form.formState.errors.subject.message!)}
                </p>
              ) : null}
            </div>
            <div className="space-y-2">
              <Label htmlFor="complaint-description">{t("complaints.form.description")}</Label>
              <Textarea
                id="complaint-description"
                rows={4}
                aria-invalid={Boolean(form.formState.errors.description)}
                aria-describedby={
                  form.formState.errors.description ? "complaint-description-error" : undefined
                }
                {...form.register("description")}
              />
              {form.formState.errors.description ? (
                <p id="complaint-description-error" className="text-sm text-destructive">
                  {t(form.formState.errors.description.message!)}
                </p>
              ) : null}
            </div>
            <div className="space-y-2">
              <Label id="complaint-type-label" htmlFor="complaint-type">
                {t("complaints.form.complainantType")}
              </Label>
              <SearchableSelect
                id="complaint-type"
                aria-labelledby="complaint-type-label"
                options={(["sender", "receiver", "other"] as const).map((value) => ({
                  value,
                  label: t(`complaints.complainantType.${value}`),
                }))}
                value={form.watch("complainantType")}
                onValueChange={(value) =>
                  form.setValue("complainantType", value as ComplaintFormValues["complainantType"])
                }
                placeholder={t("complaints.form.complainantType")}
                searchPlaceholder={t("common.table.search")}
              />
            </div>
            <div className="space-y-2">
              <Label id="complaint-mode-label" htmlFor="complaint-mode">
                {t("complaints.form.complainantMode")}
              </Label>
              <SearchableSelect
                id="complaint-mode"
                aria-labelledby="complaint-mode-label"
                options={[
                  { value: "customer", label: t("complaints.form.complainantModeCustomer") },
                  { value: "name", label: t("complaints.form.complainantModeName") },
                ]}
                value={mode}
                onValueChange={(value) =>
                  form.setValue("complainantMode", value as ComplaintFormValues["complainantMode"])
                }
                placeholder={t("complaints.form.complainantModeCustomer")}
                searchPlaceholder={t("common.table.search")}
              />
            </div>
            {mode === "customer" ? (
              <div className="space-y-2">
                <Label htmlFor="complaint-customer-id">{t("complaints.form.complainantCustomer")}</Label>
                <Input
                  id="complaint-customer-id"
                  aria-invalid={Boolean(form.formState.errors.complainantCustomerId)}
                  aria-describedby={
                    form.formState.errors.complainantCustomerId
                      ? "complaint-customer-id-error"
                      : undefined
                  }
                  {...form.register("complainantCustomerId")}
                />
                {form.formState.errors.complainantCustomerId ? (
                  <p id="complaint-customer-id-error" className="text-sm text-destructive">
                    {t(form.formState.errors.complainantCustomerId.message!)}
                  </p>
                ) : null}
              </div>
            ) : (
              <div className="space-y-2">
                <Label htmlFor="complaint-name">{t("complaints.form.complainantName")}</Label>
                <Input
                  id="complaint-name"
                  autoComplete="name"
                  aria-invalid={Boolean(form.formState.errors.complainantName)}
                  aria-describedby={
                    form.formState.errors.complainantName ? "complaint-name-error" : undefined
                  }
                  {...form.register("complainantName")}
                />
                {form.formState.errors.complainantName ? (
                  <p id="complaint-name-error" className="text-sm text-destructive">
                    {t(form.formState.errors.complainantName.message!)}
                  </p>
                ) : null}
              </div>
            )}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>{t("complaints.form.references")}</Label>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => references.append({ entityType: "invoice", entityId: "" })}
                >
                  <Plus className="size-4" />
                  {t("complaints.form.addReference")}
                </Button>
              </div>
              {references.fields.map((field, index) => (
                <div key={field.id} className="flex items-start gap-2">
                  <Label id={`complaint-reference-type-${index}-label`} className="sr-only">
                    {t("complaints.form.entityType")}
                  </Label>
                  <SearchableSelect
                    id={`complaint-reference-type-${index}`}
                    aria-labelledby={`complaint-reference-type-${index}-label`}
                    options={(
                      ["invoice", "appointment", "dailyRoute", "employee", "customer"] as const
                    ).map((value) => ({
                      value,
                      label: t(`complaints.entity.${value}`),
                    }))}
                    value={form.watch(`references.${index}.entityType`)}
                    onValueChange={(value) =>
                      form.setValue(
                        `references.${index}.entityType`,
                        value as ComplaintEntityType
                      )
                    }
                    placeholder={t("complaints.form.entityType")}
                    searchPlaceholder={t("common.table.search")}
                  />
                  <Label htmlFor={`complaint-reference-id-${index}`} className="sr-only">
                    {t("complaints.form.entityId")}
                  </Label>
                  <Input
                    id={`complaint-reference-id-${index}`}
                    placeholder={t("complaints.form.entityId")}
                    aria-invalid={Boolean(form.formState.errors.references?.[index]?.entityId)}
                    aria-describedby={
                      form.formState.errors.references?.[index]?.entityId
                        ? `complaint-reference-id-${index}-error`
                        : undefined
                    }
                    {...form.register(`references.${index}.entityId`)}
                  />
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    onClick={() => setPendingDeleteIndex(index)}
                    aria-label={t("common.actions.delete")}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                  {form.formState.errors.references?.[index]?.entityId ? (
                    <p
                      id={`complaint-reference-id-${index}-error`}
                      className="sr-only text-sm text-destructive"
                    >
                      {t(form.formState.errors.references[index]!.entityId!.message!)}
                    </p>
                  ) : null}
                </div>
              ))}
            </div>
          </CompactActionDialogBody>
          <CompactActionDialogFooter
            onCancel={() => onOpenChange(false)}
            submitLabel={t("common.actions.save")}
            submitType="submit"
            isSubmitting={create.isPending}
          />
        </form>
      </CompactActionDialogContent>
      <ConfirmDeleteDialog
        open={pendingDeleteIndex !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setPendingDeleteIndex(null);
        }}
        title={t("common.dialogs.confirmRemoveTitle", { item: t("common.dialogs.items.reference") })}
        description={t("common.dialogs.confirmRemoveDescription", { item: t("common.dialogs.items.reference") })}
        onConfirm={() => {
          if (pendingDeleteIndex == null) return;
          references.remove(pendingDeleteIndex);
          setPendingDeleteIndex(null);
        }}
      />
    </Dialog>
  );
}
