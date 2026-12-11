"use client";

import { Container, Ship } from "lucide-react";
import { useEffect, useId, useState } from "react";

import { useFormEnterNavigation } from "@/hooks/use-form-enter-navigation";
import { FormBody, FormFooter, FormSection } from "@/components/forms/form-shell";
import { DateInput } from "@/components/ui/date-input";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useTranslation } from "@/lib/i18n";
import {
  createEmptyContainerForm,
  isContainerNamePrefix,
  type ContainerFormValues,
} from "@/lib/containers/types";

type ContainerFormProps = {
  initialValues?: ContainerFormValues;
  isEditing?: boolean;
  submitLabel: string;
  isSubmitting?: boolean;
  externalError?: string | null;
  onSubmit: (values: ContainerFormValues) => void;
  onCancel: () => void;
};

export function ContainerForm({
  initialValues,
  isEditing = false,
  submitLabel,
  isSubmitting = false,
  externalError = null,
  onSubmit,
  onCancel,
}: ContainerFormProps) {
  const { t } = useTranslation();
  const [values, setValues] = useState<ContainerFormValues>(initialValues ?? createEmptyContainerForm());
  const [validationError, setValidationError] = useState<string | null>(null);
  const handleEnterNavigation = useFormEnterNavigation();
  const prefixHintId = useId();
  const prefixErrorId = useId();
  const prefixInvalid = validationError === "containers.form.validation.namePreInvalid";

  useEffect(() => {
    setValues(initialValues ?? createEmptyContainerForm());
    setValidationError(null);
  }, [initialValues]);

  function updateField<K extends keyof ContainerFormValues>(key: K, value: ContainerFormValues[K]) {
    setValues((current) => ({ ...current, [key]: value }));
    setValidationError(null);
  }

  function getValidationError(): string | null {
    if (!values.namePre.trim()) {
      return "containers.form.validation.namePreRequired";
    }

    if (!isContainerNamePrefix(values.namePre)) {
      return "containers.form.validation.namePreInvalid";
    }

    if (!values.bookingNumber.trim()) {
      return "containers.form.validation.bookingRequired";
    }

    if (values.cost.trim()) {
      const cost = Number(values.cost);
      if (!Number.isFinite(cost) || cost < 0) {
        return "containers.form.validation.costInvalid";
      }
    }

    return null;
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const error = getValidationError();
    if (error) {
      setValidationError(error);
      return;
    }

    setValidationError(null);
    onSubmit(values);
  }

  const composedPreview =
    values.namePre.trim() && values.nameYear
      ? `${values.namePre.trim()}-${values.nameYear}`
      : values.namePre.trim()
        ? t("containers.form.namePreviewPending", { pre: values.namePre.trim() })
        : t("containers.form.namePreviewEmpty");

  return (
    <form onSubmit={handleSubmit} onKeyDown={handleEnterNavigation} className="flex min-h-0 flex-1 flex-col">
      <FormBody workflow isBusy={isSubmitting}>
        <div className="grid items-start gap-5 @4xl:grid-cols-2">
          <FormSection
            variant="card"
            icon={Container}
            title={`01 · ${t("containers.form.sections.container")}`}
            description={t("containers.form.design.container")}
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="namePre">
                  {t("containers.form.fields.namePre")} <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="namePre"
                  value={values.namePre}
                  onChange={(event) => updateField("namePre", event.target.value)}
                  placeholder={t("containers.form.placeholders.namePre")}
                  aria-invalid={prefixInvalid}
                  aria-describedby={prefixInvalid ? `${prefixHintId} ${prefixErrorId}` : prefixHintId}
                  required
                />
                <p id={prefixHintId} className="text-muted-foreground text-xs">
                  {isEditing
                    ? t("containers.form.nameYearHintEdit", { year: values.nameYear || "—" })
                    : t("containers.form.nameYearHintCreate")}
                </p>
                {prefixInvalid ? (
                  <p id={prefixErrorId} role="alert" className="text-destructive text-sm">
                    {t("containers.form.validation.namePreInvalid")}
                  </p>
                ) : null}
              </div>

              <div className="space-y-1">
                <Label htmlFor="namePreview">{t("containers.form.fields.name")}</Label>
                <Input id="namePreview" value={composedPreview} readOnly className="bg-muted/40 font-mono text-xs" />
              </div>

              <div className="space-y-1">
                <Label htmlFor="containerNumber">{t("containers.form.fields.containerNumber")}</Label>
                <Input
                  id="containerNumber"
                  value={values.containerNumber}
                  onChange={(event) => updateField("containerNumber", event.target.value.toUpperCase())}
                  placeholder={t("containers.form.placeholders.containerNumber")}
                  className="font-mono text-xs"
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="bookingNumber">
                  {t("containers.form.fields.bookingNumber")} <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="bookingNumber"
                  value={values.bookingNumber}
                  onChange={(event) => updateField("bookingNumber", event.target.value)}
                  placeholder={t("containers.form.placeholders.bookingNumber")}
                  required
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="sealNumber">{t("containers.form.fields.sealNumber")}</Label>
                <Input
                  id="sealNumber"
                  value={values.sealNumber}
                  onChange={(event) => updateField("sealNumber", event.target.value)}
                  placeholder={t("containers.form.placeholders.sealNumber")}
                />
              </div>

              <div className="space-y-1 sm:col-span-2">
                <Label htmlFor="itn">{t("containers.form.fields.itn")}</Label>
                <Input
                  id="itn"
                  value={values.itn}
                  onChange={(event) => updateField("itn", event.target.value)}
                  placeholder={t("containers.form.placeholders.itn")}
                  className="font-mono text-xs"
                />
              </div>
            </div>
          </FormSection>

          <FormSection
            variant="card"
            icon={Ship}
            title={`02 · ${t("containers.form.sections.logistics")}`}
            description={t("containers.form.design.logistics")}
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="broker">{t("containers.form.fields.broker")}</Label>
                <Input
                  id="broker"
                  value={values.broker}
                  onChange={(event) => updateField("broker", event.target.value)}
                  placeholder={t("containers.form.placeholders.broker")}
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="transportCompany">{t("containers.form.fields.transportCompany")}</Label>
                <Input
                  id="transportCompany"
                  value={values.transportCompany}
                  onChange={(event) => updateField("transportCompany", event.target.value)}
                  placeholder={t("containers.form.placeholders.transportCompany")}
                />
              </div>

              <div className="space-y-1 sm:col-span-2">
                <Label htmlFor="cost">{t("containers.form.fields.cost")}</Label>
                <Input
                  id="cost"
                  type="number"
                  min={0}
                  step="0.01"
                  value={values.cost}
                  onChange={(event) => updateField("cost", event.target.value)}
                  placeholder={t("containers.form.placeholders.cost")}
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="departureDate">{t("containers.form.fields.departureDate")}</Label>
                <DateInput
                  id="departureDate"
                  value={values.departureDate}
                  onChange={(event) => updateField("departureDate", event.target.value)}
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="arrivalDate">{t("containers.form.fields.arrivalDate")}</Label>
                <DateInput
                  id="arrivalDate"
                  value={values.arrivalDate}
                  onChange={(event) => updateField("arrivalDate", event.target.value)}
                />
              </div>
            </div>
          </FormSection>
        </div>
      </FormBody>

      <FormFooter
        error={prefixInvalid ? null : validationError ? t(validationError) : externalError}
        submitLabel={submitLabel}
        isSubmitting={isSubmitting}
        onCancel={onCancel}
      />
    </form>
  );
}
