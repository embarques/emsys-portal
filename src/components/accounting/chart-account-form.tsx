"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { BookMarked } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";

import { FormBody, FormFooter, FormSection } from "@/components/forms/form-shell";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { useFormEnterNavigation } from "@/hooks/use-form-enter-navigation";
import {
  BANK_MASTER_CODE_RANGE,
  findDefaultBankMasterParent,
  listMasterClassifications,
  listMasterGlParents,
  listMasterSubTypes,
  listPermittedMasterParents,
  masterGlParentLabel,
  resolveMasterHierarchyFromParent,
  usesMasterChartParentHierarchy,
} from "@/lib/accounting/chart-accounts/master-chart-hierarchy";
import {
  findChartAccountParent,
  isNestingParentAccount,
} from "@/lib/accounting/chart-accounts/create-from-parent";
import { createChartAccountSchema } from "@/lib/accounting/chart-accounts/schemas/chart-account.schema";
import type {
  ChartAccount,
  ChartAccountType,
  ChartAccountValues,
} from "@/lib/accounting/chart-accounts/types";
import type { Branch } from "@/lib/branches/types";
import { useMasterChartParents } from "@/lib/accounting/chart-accounts/hooks/use-chart-accounts";
import { normalizeApiError } from "@/lib/api/axios";
import { useTranslation } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const textareaClassName =
  "flex min-h-24 w-full rounded-md border border-input bg-card px-3 py-2 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px]";

const ACCOUNT_TYPES: ChartAccountType[] = [
  "LIABILITY",
  "EQUITY",
  "CONTRA-REVENUE",
  "ASSET",
  "EXPENSE",
  "REVENUE",
  "BANK",
  "LOAN",
];

type Props = {
  initialValues: ChartAccountValues;
  branches: Branch[];
  accounts: ChartAccount[];
  isEditing: boolean;
  isSubmitting: boolean;
  error?: string | null;
  onSubmit: (values: ChartAccountValues) => void;
  onCancel: () => void;
};

export function ChartAccountForm({
  initialValues,
  branches,
  accounts,
  isEditing,
  isSubmitting,
  error,
  onSubmit,
  onCancel,
}: Props) {
  const { t } = useTranslation();
  const handleEnterNavigation = useFormEnterNavigation();
  const schema = useMemo(() => createChartAccountSchema(t), [t]);
  const {
    formState: { errors },
    handleSubmit,
    register,
    reset,
    setValue,
    watch,
  } = useForm<ChartAccountValues>({
    resolver: zodResolver(schema),
    defaultValues: initialValues,
  });

  const [classification, setClassification] = useState("");
  const [subType, setSubType] = useState("");

  const accountTypeOptions = useMemo(
    () =>
      ACCOUNT_TYPES.map((accountType) => ({
        value: accountType,
        label: t(`accounting.chartOfAccounts.types.${accountType}`),
      })),
    [t],
  );

  const branchOptions = useMemo(
    () => [
      {
        value: "",
        label: t("accounting.chartOfAccounts.form.options.allBranches"),
      },
      ...branches.map((branch) => ({
        value: String(branch.id),
        label: `${branch.code} — ${branch.name}`,
        keywords: [branch.code, branch.name],
      })),
    ],
    [branches, t],
  );

  const parentsQuery = useMasterChartParents();
  const masterParents = useMemo(
    () => parentsQuery.data ?? accounts.filter((account) => account.templateLayer === 3),
    [parentsQuery.data, accounts],
  );
  const type = watch("type");
  const branchId = watch("branchId");
  const parentAccountId = watch("parentAccountId");
  const parentAccountName = watch("parentAccountName");
  /** Opened from tree Add Child — keep type/parent aligned with the selected node. */
  const createFromParent = !isEditing && initialValues.parentAccountId != null;
  const selectedParent = useMemo(
    () => findChartAccountParent(parentAccountId, accounts, masterParents),
    [accounts, masterParents, parentAccountId],
  );
  const useNestingParent = isNestingParentAccount(selectedParent, accounts);
  const useMasterHierarchy =
    usesMasterChartParentHierarchy(type) && !useNestingParent;
  const lockTreePrefill = createFromParent;

  useEffect(() => {
    reset(initialValues);
    const initialParent = findChartAccountParent(
      initialValues.parentAccountId,
      accounts,
      masterParents,
    );
    if (
      !usesMasterChartParentHierarchy(initialValues.type) ||
      isNestingParentAccount(initialParent, accounts)
    ) {
      setClassification("");
      setSubType("");
      return;
    }
    const resolved = resolveMasterHierarchyFromParent(
      masterParents,
      initialValues.parentAccountId,
    );
    setClassification(resolved.classification ?? "");
    setSubType(resolved.subType ?? "");
    // accounts/masterParents intentionally omitted: loading should not wipe in-progress edits.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sync cascade only when the edited account changes
  }, [initialValues, reset]);

  const permittedParents = useMemo(
    () =>
      listPermittedMasterParents(
        masterParents,
        type === "BANK" ? { codeRange: BANK_MASTER_CODE_RANGE } : undefined,
      ),
    [masterParents, type],
  );

  const classificationOptions = useMemo(
    () =>
      listMasterClassifications(permittedParents).map((value) => ({
        value,
        label: value,
        keywords: [value],
      })),
    [permittedParents],
  );

  const subTypeOptions = useMemo(
    () =>
      listMasterSubTypes(permittedParents, classification).map((value) => ({
        value,
        label: value,
        keywords: [value],
      })),
    [classification, permittedParents],
  );

  const glParentOptions = useMemo(
    () => [
      { value: "", label: t("accounting.chartOfAccounts.form.options.notSubAccount") },
      ...listMasterGlParents(permittedParents, classification, subType).map((account) => ({
        value: String(account.id),
        label: masterGlParentLabel(account),
        keywords: [account.displayName, account.name, account.codeRange].filter(Boolean) as string[],
      })),
    ],
    [classification, permittedParents, subType, t],
  );

  const sameTypeParentOptions = useMemo(
    () => [
      { value: "", label: t("accounting.chartOfAccounts.form.options.notSubAccount") },
      ...accounts
        .filter((account) => account.type === type && !account.nonPosting)
        .map((account) => ({
          value: String(account.id),
          label: account.displayName || account.name,
          keywords: [account.displayName, account.name].filter(Boolean) as string[],
        })),
    ],
    [accounts, t, type],
  );

  useEffect(() => {
    if (!useMasterHierarchy || parentAccountId == null) return;
    const resolved = resolveMasterHierarchyFromParent(masterParents, parentAccountId);
    if (resolved.classification) setClassification(resolved.classification);
    if (resolved.subType) setSubType(resolved.subType);
  }, [masterParents, parentAccountId, useMasterHierarchy]);

  useEffect(() => {
    if (isEditing || type !== "BANK" || createFromParent) return;
    const parent = masterParents.find((account) => account.id === parentAccountId);
    if (parent?.templateLayer === 3 && parent.codeRange === BANK_MASTER_CODE_RANGE) return;
    const general = findDefaultBankMasterParent(masterParents);
    if (!general) return;
    setValue("parentAccountId", general.id);
    setValue("parentAccountName", general.name);
  }, [masterParents, createFromParent, isEditing, parentAccountId, setValue, type]);

  function clearParentAccount() {
    setValue("parentAccountId", undefined);
    setValue("parentAccountName", "");
  }

  function applyParentAccount(
    account: Pick<ChartAccount, "id" | "name" | "displayName"> | undefined,
  ) {
    setValue("parentAccountId", account?.id);
    setValue("parentAccountName", account?.displayName ?? account?.name ?? "");
  }

  return (
    <form
      onSubmit={handleSubmit(onSubmit)}
      onKeyDown={handleEnterNavigation}
      className="flex min-h-0 flex-1 flex-col"
    >
      <FormBody isBusy={isSubmitting}>
        <FormSection
          icon={BookMarked}
          title={t("accounting.chartOfAccounts.form.sections.account")}
        >
          <div className="space-y-2.5">
            <div className="space-y-1">
              <Label htmlFor="account-name">
                {t("accounting.chartOfAccounts.form.fields.displayName")}
              </Label>
              <Input
                id="account-name"
                autoFocus
                aria-invalid={Boolean(errors.displayName)}
                {...register("displayName")}
              />
              {errors.displayName ? (
                <p role="alert" className="text-sm text-destructive">
                  {errors.displayName.message}
                </p>
              ) : null}
            </div>

            <div className="space-y-1">
              <Label htmlFor="account-type">
                {t("accounting.chartOfAccounts.form.fields.type")}
              </Label>
              <SearchableSelect
                id="account-type"
                value={type ?? ""}
                onValueChange={(next) => {
                  if (lockTreePrefill) return;
                  setValue("type", next as ChartAccountType, { shouldValidate: true });
                  clearParentAccount();
                  setClassification("");
                  setSubType("");
                }}
                options={accountTypeOptions}
                disabled={lockTreePrefill}
                placeholder={t("accounting.chartOfAccounts.form.placeholders.type")}
                mobileSheet
              />
              {lockTreePrefill ? (
                <p className="text-xs text-muted-foreground">
                  {t("accounting.chartOfAccounts.form.hints.typeFromTree")}
                </p>
              ) : isEditing ? (
                <p className="text-xs text-muted-foreground">
                  {t("accounting.chartOfAccounts.form.hints.typeChange")}
                </p>
              ) : null}
            </div>

            <div className="space-y-1">
              <Label htmlFor="account-branch">
                {t("accounting.chartOfAccounts.form.fields.branch")}
              </Label>
              <SearchableSelect
                id="account-branch"
                value={branchId != null ? String(branchId) : ""}
                onValueChange={(next) => {
                  const branch = branches.find((item) => item.id === Number(next));
                  setValue("branchId", branch?.id);
                  setValue("branchCode", branch?.code ?? "");
                }}
                options={branchOptions}
                placeholder={t("accounting.chartOfAccounts.form.placeholders.branch")}
                searchPlaceholder={t(
                  "accounting.chartOfAccounts.form.placeholders.branchSearch",
                )}
                mobileSheet
              />
            </div>

            {parentsQuery.isError ? (
              <p role="alert" className="text-sm text-destructive">
                {normalizeApiError(parentsQuery.error).message}
              </p>
            ) : null}

            {useNestingParent ? (
              <div className="space-y-1">
                <Label htmlFor="parent-account">
                  {t("accounting.chartOfAccounts.form.fields.parent")}
                </Label>
                <SearchableSelect
                  id="parent-account"
                  value={parentAccountId != null ? String(parentAccountId) : ""}
                  onValueChange={() => undefined}
                  options={[
                    {
                      value: parentAccountId != null ? String(parentAccountId) : "",
                      label:
                        parentAccountName ||
                        selectedParent?.displayName ||
                        selectedParent?.name ||
                        String(parentAccountId ?? ""),
                    },
                  ]}
                  disabled
                  placeholder={t("accounting.chartOfAccounts.form.placeholders.parent")}
                  mobileSheet
                />
                <p className="text-xs text-muted-foreground">
                  {createFromParent
                    ? t("accounting.chartOfAccounts.form.hints.parentFromTree")
                    : t("accounting.chartOfAccounts.form.hints.nestedParentLocked")}
                </p>
                {type === "BANK" || type === "ASSET" ? (
                  <p className="text-xs text-muted-foreground">
                    {t(
                      `accounting.chartOfAccounts.form.hints.${type === "BANK" ? "bankParent" : "cashParent"}`,
                    )}
                  </p>
                ) : null}
              </div>
            ) : useMasterHierarchy ? (
              <fieldset className="space-y-2.5">
                <legend className="sr-only">
                  {t("accounting.chartOfAccounts.form.fields.parent")}
                </legend>

                <div className="space-y-1">
                  <Label htmlFor="account-classification">
                    {t("accounting.chartOfAccounts.form.fields.classification")}
                  </Label>
                  <SearchableSelect
                    id="account-classification"
                    value={classification}
                    onValueChange={(next) => {
                      if (lockTreePrefill) return;
                      setClassification(next);
                      setSubType("");
                      clearParentAccount();
                    }}
                    options={classificationOptions}
                    disabled={lockTreePrefill}
                    placeholder={t(
                      "accounting.chartOfAccounts.form.placeholders.classification",
                    )}
                    searchPlaceholder={t(
                      "accounting.chartOfAccounts.form.placeholders.classificationSearch",
                    )}
                    mobileSheet
                  />
                </div>

                <div className="space-y-1">
                  <Label htmlFor="account-subtype">
                    {t("accounting.chartOfAccounts.form.fields.subType")}
                  </Label>
                  <SearchableSelect
                    id="account-subtype"
                    value={subType}
                    onValueChange={(next) => {
                      if (lockTreePrefill) return;
                      setSubType(next);
                      clearParentAccount();
                    }}
                    options={subTypeOptions}
                    disabled={lockTreePrefill || !classification}
                    placeholder={t("accounting.chartOfAccounts.form.placeholders.subType")}
                    searchPlaceholder={t(
                      "accounting.chartOfAccounts.form.placeholders.subTypeSearch",
                    )}
                    mobileSheet
                  />
                </div>

                <div className="space-y-1">
                  <Label htmlFor="parent-account">
                    {t("accounting.chartOfAccounts.form.fields.parent")}
                  </Label>
                  <SearchableSelect
                    id="parent-account"
                    value={parentAccountId != null ? String(parentAccountId) : ""}
                    onValueChange={(next) => {
                      if (lockTreePrefill) return;
                      if (!next) {
                        clearParentAccount();
                        return;
                      }
                      const account = permittedParents.find((item) => item.id === Number(next));
                      applyParentAccount(account);
                    }}
                    options={glParentOptions}
                    disabled={lockTreePrefill || !classification || !subType}
                    placeholder={t("accounting.chartOfAccounts.form.placeholders.parent")}
                    searchPlaceholder={t(
                      "accounting.chartOfAccounts.form.placeholders.parentSearch",
                    )}
                    mobileSheet
                  />
                  {lockTreePrefill ? (
                    <p className="text-xs text-muted-foreground">
                      {t("accounting.chartOfAccounts.form.hints.parentFromTree")}
                    </p>
                  ) : type === "BANK" || type === "ASSET" ? (
                    <p className="text-xs text-muted-foreground">
                      {t(
                        `accounting.chartOfAccounts.form.hints.${type === "BANK" ? "bankParent" : "cashParent"}`,
                      )}
                    </p>
                  ) : null}
                </div>
              </fieldset>
            ) : (
              <div className="space-y-1">
                <Label htmlFor="parent-account">
                  {t("accounting.chartOfAccounts.form.fields.parent")}
                </Label>
                <SearchableSelect
                  id="parent-account"
                  value={parentAccountId != null ? String(parentAccountId) : ""}
                  onValueChange={(next) => {
                    if (!next) {
                      clearParentAccount();
                      return;
                    }
                    const account = accounts.find((item) => item.id === Number(next));
                    applyParentAccount(account);
                  }}
                  options={sameTypeParentOptions}
                  placeholder={t("accounting.chartOfAccounts.form.placeholders.parent")}
                  searchPlaceholder={t(
                    "accounting.chartOfAccounts.form.placeholders.parentSearch",
                  )}
                  mobileSheet
                />
              </div>
            )}

            <div className="space-y-1">
              <Label htmlFor="account-code">
                {t("accounting.chartOfAccounts.form.fields.code")}
              </Label>
              <Input
                id="account-code"
                inputMode="numeric"
                maxLength={4}
                aria-invalid={Boolean(errors.code)}
                {...register("code")}
              />
              {errors.code ? (
                <p role="alert" className="text-sm text-destructive">
                  {errors.code.message}
                </p>
              ) : null}
            </div>

            <div className="space-y-1">
              <Label htmlFor="account-description">
                {t("accounting.chartOfAccounts.form.fields.description")}
              </Label>
              <textarea
                id="account-description"
                rows={3}
                className={cn(textareaClassName)}
                {...register("description")}
              />
            </div>
          </div>
        </FormSection>
      </FormBody>

      <FormFooter
        error={error}
        isSubmitting={isSubmitting}
        onCancel={onCancel}
        submitLabel={
          isEditing
            ? t("common.actions.saveChanges")
            : t("accounting.chartOfAccounts.form.createSubmit")
        }
      />
    </form>
  );
}
