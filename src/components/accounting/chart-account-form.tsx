"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { BookMarked } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useForm, useWatch } from "react-hook-form";

import { FormBody, FormFooter, FormSection } from "@/components/forms/form-shell";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { useFormEnterNavigation } from "@/hooks/use-form-enter-navigation";
import {
  findDefaultBankAccount,
  findDefaultCashAccount,
  inferChartAccountTypeFromParent,
  isCashAccount,
  isChartAccountGroup,
} from "@/lib/accounting/chart-accounts/account-roles";
import { findChartAccountParent, isNestingParentAccount } from "@/lib/accounting/chart-accounts/create-from-parent";
import { useMasterChartParents } from "@/lib/accounting/chart-accounts/hooks/use-chart-accounts";
import {
  BANK_MASTER_CODE_RANGE,
  listPermittedMasterParents,
  masterGlParentLabel,
  usesMasterChartParentHierarchy,
} from "@/lib/accounting/chart-accounts/master-chart-hierarchy";
import { createChartAccountSchema } from "@/lib/accounting/chart-accounts/schemas/chart-account.schema";
import type { ChartAccount, ChartAccountType, ChartAccountValues } from "@/lib/accounting/chart-accounts/types";
import { normalizeApiError } from "@/lib/api/axios";
import type { Branch } from "@/lib/branches/types";
import { useTranslation } from "@/lib/i18n";

const BUCKET_TYPES = ["CASH", "BANK", "LOAN", "EXPENSE", "REVENUE", "CONTRA-REVENUE", "ASSET", "LIABILITY"] as const;
type BucketType = ChartAccountType | "CASH";

type Props = {
  initialValues: ChartAccountValues;
  branches: Branch[];
  accounts: ChartAccount[];
  accountId?: number;
  isSubmitting: boolean;
  error?: string | null;
  onSubmit: (values: ChartAccountValues) => void;
  onCancel: () => void;
};

function AccountFieldLabel({ id, required, children }: { id: string; required?: boolean; children: ReactNode }) {
  return (
    <Label htmlFor={id}>
      {children}
      {required && <span className="text-destructive" aria-hidden="true"> *</span>}
    </Label>
  );
}

function accountOption(account: Pick<ChartAccount, "id" | "displayName" | "name">) {
  return { value: String(account.id), label: account.displayName || account.name };
}

export function ChartAccountForm({
  initialValues,
  branches,
  accounts,
  accountId,
  isSubmitting,
  error,
  onSubmit,
  onCancel,
}: Props) {
  const { t } = useTranslation();
  const handleEnterNavigation = useFormEnterNavigation();
  const parentsQuery = useMasterChartParents();
  const masterParents = parentsQuery.data ?? accounts.filter((account) => account.templateLayer === 3);
  const permittedParents = listPermittedMasterParents(masterParents);
  const isEditing = accountId != null;
  const fromTree = !isEditing && initialValues.parentAccountId != null;
  const initialParent = findChartAccountParent(initialValues.parentAccountId, accounts, masterParents);
  const initialIsCash = initialParent && isCashAccount(initialParent, accounts);
  const [bucketType, setBucketType] = useState<BucketType | "">(
    initialIsCash ? "CASH" : isEditing || fromTree ? initialValues.type : "",
  );
  const fixedParent = fromTree || (isEditing && isNestingParentAccount(initialParent, accounts));
  const isCash = bucketType === "CASH";
  const isBank = bucketType === "BANK";
  const isLoan = bucketType === "LOAN";
  const usesFolder = Boolean(bucketType) && !isCash && !isBank && usesMasterChartParentHierarchy(bucketType);
  const folders = usesFolder
    ? permittedParents.filter((parent) =>
        inferChartAccountTypeFromParent(parent) === bucketType &&
        (parent.codeRange !== "1000-1099" || parent.id === initialParent?.id),
      )
    : [];
  const defaultParent = isCash ? findDefaultCashAccount(accounts) : isBank
    ? findDefaultBankAccount(accounts) : isLoan ? folders[0] : undefined;

  const {
    formState: { errors },
    handleSubmit,
    register,
    setValue,
    clearErrors,
    control,
  } = useForm<ChartAccountValues>({
    defaultValues: initialValues,
    resolver: (values, context, options) => {
      const selected = findChartAccountParent(values.parentAccountId, accounts, masterParents) ?? defaultParent;
      return zodResolver(createChartAccountSchema(t, {
        codeRange: isCash ? "1000-1099" : isBank ? BANK_MASTER_CODE_RANGE : selected?.codeRange,
        requireCode: isCash || usesFolder,
      }))(values, context, options);
    },
  });

  const [explicitParentId, branchId] = useWatch({ control, name: ["parentAccountId", "branchId"] });
  const selectedParent = findChartAccountParent(explicitParentId, accounts, masterParents) ?? defaultParent;
  const selectedParentId = selectedParent?.id ?? explicitParentId;
  const needsParent = isCash || isBank || usesFolder;
  const showDetails = Boolean(bucketType) && (!needsParent || selectedParentId != null);
  const codeRange = isCash ? "1000-1099" : isBank ? BANK_MASTER_CODE_RANGE : selectedParent?.codeRange;
  const requiresCode = isCash || usesFolder;
  const showFolder = usesFolder && !fixedParent && (!isLoan || folders.length > 1);
  const emptyParent = { value: "", label: t("accounting.chartOfAccounts.form.options.notSubAccount") };

  const parentById = new Map(accounts.map((account) => [account.id, account]));
  function canUseParent(account: ChartAccount) {
    const seen = new Set<number>();
    let ancestor: ChartAccount | undefined = account;
    while (ancestor) {
      if (ancestor.id === accountId || seen.has(ancestor.id)) return false;
      seen.add(ancestor.id);
      ancestor = parentById.get(ancestor.parentAccount?.id ?? 0);
    }
    return true;
  }
  const ledgerParents = !fixedParent && bucketType && !usesFolder
    ? accounts.filter((account) => {
        if (isChartAccountGroup(account) || !canUseParent(account)) return false;
        if (isCash) return isCashAccount(account, accounts);
        if (isBank) return account.type === "BANK";
        return account.type === bucketType && (!account.systemAccount || account.id === explicitParentId);
      })
    : [];
  const showLedgerParent = ledgerParents.length > (isCash || isBank ? 1 : 0);
  const branchOptions = [
    ...(!isLoan ? [{ value: "", label: t("accounting.chartOfAccounts.form.options.allBranches") }] : []),
    ...branches.map((branch) => ({
      value: String(branch.id),
      label: `${branch.code} — ${branch.name}`,
    })),
  ];

  function selectParent(id: string) {
    const account = findChartAccountParent(Number(id), accounts, masterParents);
    setValue("parentAccountId", account?.id);
    setValue("parentAccountName", account?.displayName || account?.name || undefined);
    clearErrors("code");
  }

  return (
    <form
      noValidate
      onSubmit={handleSubmit((values) => {
        if (!showDetails) return;
        onSubmit({
          ...values,
          parentAccountId: selectedParentId,
          parentAccountName: values.parentAccountName ?? selectedParent?.displayName,
        });
      })}
      onKeyDown={handleEnterNavigation}
      className="flex min-h-0 flex-1 flex-col"
    >
      <FormBody isBusy={isSubmitting}>
        <FormSection icon={BookMarked} title={t("accounting.chartOfAccounts.form.sections.account")}>
          <div className="space-y-2.5">
            {fixedParent ? (
              <p className="text-sm text-muted-foreground">
                {t(`accounting.chartOfAccounts.types.${bucketType}`)}
                {" · "}
                {selectedParent?.displayName || initialValues.parentAccountName}
              </p>
            ) : (
              <div className="space-y-1">
                <AccountFieldLabel id="account-type" required>{t("accounting.chartOfAccounts.form.fields.type")}</AccountFieldLabel>
                <SearchableSelect
                  id="account-type"
                  value={bucketType}
                  onValueChange={(next) => {
                    const selected = next as BucketType | "";
                    if (selected === bucketType) return;
                    setBucketType(selected);
                    if (selected) setValue("type", selected === "CASH" ? "ASSET" : selected);
                    selectParent("");
                    setValue("code", "");
                    clearErrors();
                  }}
                  options={(bucketType === "EQUITY" ? [...BUCKET_TYPES, "EQUITY"] : BUCKET_TYPES).map((type) => ({
                    value: type,
                    label: t(`accounting.chartOfAccounts.types.${type}`),
                  }))}
                  placeholder={t("accounting.chartOfAccounts.form.placeholders.type")}
                  required
                  mobileSheet
                />
              </div>
            )}

            {showFolder && (
              <div className="space-y-1">
                <AccountFieldLabel id="parent-account" required>{t("accounting.chartOfAccounts.form.fields.folder")}</AccountFieldLabel>
                <SearchableSelect
                  id="parent-account"
                  value={selectedParentId?.toString() ?? ""}
                  onValueChange={selectParent}
                  options={folders.map((account) => ({ value: String(account.id), label: masterGlParentLabel(account) }))}
                  placeholder={t("accounting.chartOfAccounts.form.placeholders.folder")}
                  loading={parentsQuery.isLoading}
                  required
                  mobileSheet
                />
              </div>
            )}
            {needsParent && !selectedParentId && parentsQuery.isError && (
              <p role="alert" className="text-sm text-destructive">{normalizeApiError(parentsQuery.error).message}</p>
            )}

            {showDetails && (
              <>
                <div className="space-y-1">
                  <AccountFieldLabel id="account-name" required>{t("accounting.chartOfAccounts.form.fields.displayName")}</AccountFieldLabel>
                  <Input id="account-name" required aria-invalid={Boolean(errors.displayName)} {...register("displayName")} />
                  {errors.displayName && <p role="alert" className="text-sm text-destructive">{errors.displayName.message}</p>}
                </div>

                {showLedgerParent && (
                  <div className="space-y-1">
                    <AccountFieldLabel id="parent-account">{t("accounting.chartOfAccounts.form.fields.parent")}</AccountFieldLabel>
                    <SearchableSelect
                      id="parent-account"
                      value={selectedParentId?.toString() ?? ""}
                      onValueChange={selectParent}
                      options={[...(!isCash && !isBank ? [emptyParent] : []), ...ledgerParents.map(accountOption)]}
                      placeholder={t("accounting.chartOfAccounts.form.placeholders.parent")}
                      mobileSheet
                    />
                  </div>
                )}

                {(isLoan || branches.length > 0) && (
                  <div className="space-y-1">
                    <AccountFieldLabel id="account-branch" required={isLoan}>{t("accounting.chartOfAccounts.form.fields.branch")}</AccountFieldLabel>
                    <SearchableSelect
                      id="account-branch"
                      value={branchId?.toString() ?? ""}
                      onValueChange={(next) => {
                        const branch = branches.find((item) => item.id === Number(next));
                        setValue("branchId", branch?.id, { shouldValidate: Boolean(errors.branchId) });
                        setValue("branchCode", branch?.code);
                      }}
                      options={branchOptions}
                      placeholder={t(`accounting.chartOfAccounts.form.placeholders.${isLoan ? "requiredBranch" : "branch"}`)}
                      required={isLoan}
                      aria-invalid={Boolean(errors.branchId)}
                      mobileSheet
                    />
                    {errors.branchId && <p role="alert" className="text-sm text-destructive">{errors.branchId.message}</p>}
                  </div>
                )}

                <div className="space-y-1">
                  <AccountFieldLabel id="account-code" required={requiresCode}>{t("accounting.chartOfAccounts.form.fields.code")}</AccountFieldLabel>
                  <Input
                    id="account-code"
                    inputMode="numeric"
                    maxLength={4}
                    required={requiresCode}
                    aria-invalid={Boolean(errors.code)}
                    placeholder={codeRange}
                    {...register("code")}
                  />
                  {isBank && !isEditing && <p className="text-xs text-muted-foreground">{t("accounting.chartOfAccounts.form.hints.autoBankCode")}</p>}
                  {errors.code && <p role="alert" className="text-sm text-destructive">{errors.code.message}</p>}
                </div>

                <div className="space-y-1">
                  <AccountFieldLabel id="account-description">{t("accounting.chartOfAccounts.form.fields.description")}</AccountFieldLabel>
                  <textarea
                    id="account-description"
                    rows={3}
                    className="flex min-h-24 w-full rounded-md border border-input bg-card px-3 py-2 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px]"
                    aria-invalid={Boolean(errors.description)}
                    {...register("description")}
                  />
                  {errors.description && <p role="alert" className="text-sm text-destructive">{errors.description.message}</p>}
                </div>
              </>
            )}
          </div>
        </FormSection>
      </FormBody>

      <FormFooter
        error={error}
        isSubmitting={isSubmitting}
        submitDisabled={!showDetails}
        onCancel={onCancel}
        submitLabel={t(isEditing ? "common.actions.saveChanges" : "accounting.chartOfAccounts.form.createSubmit")}
      />
    </form>
  );
}
