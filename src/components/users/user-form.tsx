"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { CalendarDays, CalendarRange, CheckCircle2, Clock, KeyRound, ShieldCheck, XCircle } from "lucide-react";
import { useEffect, useMemo } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";

import { FormBody, FormFooter, FormSection } from "@/components/forms/form-shell";
import { ChoiceTiles } from "@/components/ui/choice-tiles";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { Switch } from "@/components/ui/switch";
import { SwitchField } from "@/components/ui/switch-field";
import { useFormEnterNavigation } from "@/hooks/use-form-enter-navigation";
import { formatBranchFilterLabel } from "@/lib/branches/display";
import { useBranchPicker } from "@/lib/branches/hooks/use-branches";
import { useCanSelectAnyBranch } from "@/lib/branches/hooks/use-can-select-any-branch";
import { resolveUserBranchRef } from "@/lib/branches/user-branch";
import { normalizeApiError } from "@/lib/api/axios";
import { useTranslation } from "@/lib/i18n";
import { useRoles } from "@/lib/roles/hooks/use-roles";
import { DEFAULT_ROLE_LIST_PARAMS } from "@/lib/roles/types";
import { DEFAULT_DAY_END, DEFAULT_DAY_START, type LoginScheduleMode } from "@/lib/users/login-schedule";
import { createUserFormSchema } from "@/lib/users/schemas/user.schema";
import { useCurrentUser } from "@/lib/users/hooks/use-users";
import { createEmptyUserForm, type UserFormValues } from "@/lib/users/types";
import { cn } from "@/lib/utils";

type Props = {
  initialValues?: UserFormValues;
  isEditing?: boolean;
  submitLabel: string;
  isSubmitting?: boolean;
  externalError?: string | null;
  onSubmit: (values: UserFormValues) => void | Promise<void>;
  onCancel: () => void;
};

export function UserForm({
  initialValues,
  isEditing = false,
  submitLabel,
  isSubmitting = false,
  externalError,
  onSubmit,
  onCancel,
}: Props) {
  const { t } = useTranslation();
  const { canSelectAnyBranch } = useCanSelectAnyBranch();
  const currentUserQuery = useCurrentUser();
  const branchesQuery = useBranchPicker(200);
  const rolesQuery = useRoles({ ...DEFAULT_ROLE_LIST_PARAMS, limit: 200 });

  const userFormSchema = useMemo(
    () =>
      createUserFormSchema(isEditing, {
        selectOption: t("users.form.validation.selectOption"),
        validEmail: t("users.form.validation.validEmail"),
        nameRequired: t("users.form.validation.nameRequired"),
        validTime: t("users.form.validation.validTime"),
        startTimeRequired: t("users.form.validation.startTimeRequired"),
        endTimeRequired: t("users.form.validation.endTimeRequired"),
        dayRequired: t("users.form.validation.dayRequired"),
        passwordMinLength: t("users.form.validation.passwordMinLength"),
        confirmPasswordRequired: t("users.form.validation.confirmPasswordRequired"),
        passwordsDoNotMatch: t("users.form.validation.passwordsDoNotMatch"),
      }),
    [isEditing, t],
  );

  const {
    control,
    formState: { errors },
    getValues,
    handleSubmit,
    register,
    reset,
    setValue,
  } = useForm<UserFormValues>({
    resolver: zodResolver(userFormSchema),
    defaultValues: initialValues ?? createEmptyUserForm(),
    mode: "onChange",
  });
  const handleEnterNavigation = useFormEnterNavigation();
  const restrictLoginHours = useWatch({ control, name: "restrictLoginHours" });
  const loginScheduleMode = useWatch({ control, name: "loginScheduleMode" });
  const daySchedules = useWatch({ control, name: "daySchedules" });
  const selectedBranch = useWatch({ control, name: "branch" });
  const selectedRole = useWatch({ control, name: "role" });
  const password = useWatch({ control, name: "password" });
  const confirmPassword = useWatch({ control, name: "confirmPassword" });
  const scheduleModeOptions = useMemo(
    () => [
      {
        value: "everyday" as const,
        label: t("users.form.fields.scheduleEveryday"),
        description: t("users.form.fields.scheduleEverydayHint"),
        icon: CalendarDays,
      },
      {
        value: "byDay" as const,
        label: t("users.form.fields.scheduleByDay"),
        description: t("users.form.fields.scheduleByDayHint"),
        icon: CalendarRange,
      },
    ],
    [t],
  );
  const passwordValid = password.length >= 6;
  const passwordInvalid = Boolean(password) && !passwordValid;
  const confirmationValid = Boolean(confirmPassword) && confirmPassword === password;
  const confirmationInvalid = Boolean(confirmPassword) && !confirmationValid;

  useEffect(() => reset(initialValues ?? createEmptyUserForm()), [initialValues, reset]);

  const branches = useMemo(() => branchesQuery.data?.items ?? [], [branchesQuery.data?.items]);
  const userBranchRef = resolveUserBranchRef(currentUserQuery.data?.branch, branches);
  const roles = useMemo(
    () => (rolesQuery.data?.items ?? []).filter((role) => role.active),
    [rolesQuery.data?.items],
  );

  useEffect(() => {
    const current = getValues("branch");
    if (!current.id || current.name.trim()) return;
    const match = branches.find((item) => item.id === current.id);
    if (!match?.name.trim()) return;
    setValue("branch", { id: match.id, name: match.name }, { shouldDirty: false, shouldValidate: true });
  }, [branches, getValues, setValue]);

  useEffect(() => {
    if (isEditing) return;

    if (!canSelectAnyBranch && userBranchRef) {
      setValue(
        "branch",
        { id: userBranchRef.id, name: userBranchRef.name },
        { shouldDirty: false, shouldValidate: true },
      );
      return;
    }

    const current = getValues("branch");
    if (current.id > 0) return;
    if (!userBranchRef) return;
    setValue(
      "branch",
      { id: userBranchRef.id, name: userBranchRef.name },
      { shouldDirty: false, shouldValidate: true },
    );
  }, [canSelectAnyBranch, getValues, isEditing, setValue, userBranchRef]);

  useEffect(() => {
    if (isEditing || selectedRole.id > 0) return;
    const defaultRole = roles.find((role) => role.name.trim().toLowerCase() === "user");
    if (!defaultRole) return;
    const defaultRoleId = Number(defaultRole.roleId);
    if (!Number.isInteger(defaultRoleId) || defaultRoleId <= 0) return;

    setValue(
      "role",
      { id: defaultRoleId, name: defaultRole.name },
      { shouldDirty: false, shouldValidate: true },
    );
  }, [isEditing, roles, selectedRole.id, setValue]);

  const branchSelectOptions = useMemo(() => {
    if (canSelectAnyBranch) {
      return branches.map((branch) => ({
        value: String(branch.id),
        label: formatBranchFilterLabel(branch),
      }));
    }

    const locked =
      (selectedBranch.id > 0
        ? branches.find((branch) => branch.id === selectedBranch.id) ?? {
            id: selectedBranch.id,
            code: "",
            name: selectedBranch.name,
          }
        : null) ??
      (userBranchRef
        ? { id: userBranchRef.id, code: userBranchRef.code, name: userBranchRef.name }
        : null);

    return locked
      ? [{ value: String(locked.id), label: formatBranchFilterLabel(locked) }]
      : [];
  }, [branches, canSelectAnyBranch, selectedBranch.id, selectedBranch.name, userBranchRef]);

  const selectorsLoading = branchesQuery.isLoading || rolesQuery.isLoading;
  const selectorError = branchesQuery.error ?? rolesQuery.error;
  const noOptions = !selectorsLoading && !selectorError && (branches.length === 0 || roles.length === 0);

  return (
    <form
      onSubmit={handleSubmit(onSubmit)}
      onKeyDown={handleEnterNavigation}
      className="flex min-h-0 flex-1 flex-col"
    >
      <FormBody workflow isBusy={isSubmitting}>
        <FormSection variant="card" icon={KeyRound} title={`01 · ${t("users.form.sections.profile")}`} description={t("users.form.design.profile")}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t("users.form.fields.email")} required error={errors.email?.message}>
              <Input
                id="email"
                type="email"
                {...register("email")}
                placeholder={t("users.form.placeholders.email")}
                aria-invalid={Boolean(errors.email)}
                readOnly={isEditing}
                autoFocus
              />
            </Field>
            <Field label={t("users.form.fields.name")} required error={errors.name?.message}>
              <Input
                id="name"
                {...register("name")}
                placeholder={t("users.form.placeholders.name")}
                aria-invalid={Boolean(errors.name)}
              />
            </Field>
          </div>
          {!isEditing ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t("users.form.fields.password")} required>
                <Input
                  id="password"
                  type="password"
                  {...register("password")}
                  placeholder={t("users.form.placeholders.password")}
                  autoComplete="new-password"
                  aria-invalid={passwordInvalid || Boolean(errors.password)}
                  aria-describedby="password-status"
                  className={passwordFieldClassName(passwordValid, passwordInvalid || Boolean(errors.password))}
                />
                <PasswordStatus
                  id="password-status"
                  valid={passwordValid}
                  invalid={passwordInvalid || Boolean(errors.password)}
                  message={
                    passwordValid
                      ? t("users.form.password.valid")
                      : (errors.password?.message ?? t("users.form.password.minLength"))
                  }
                />
              </Field>
              <Field label={t("users.form.fields.confirmPassword")} required>
                <Input
                  id="confirmPassword"
                  type="password"
                  {...register("confirmPassword")}
                  placeholder={t("users.form.placeholders.confirmPassword")}
                  autoComplete="new-password"
                  aria-invalid={confirmationInvalid || Boolean(errors.confirmPassword)}
                  aria-describedby="confirm-password-status"
                  className={passwordFieldClassName(
                    confirmationValid,
                    confirmationInvalid || Boolean(errors.confirmPassword),
                  )}
                />
                <PasswordStatus
                  id="confirm-password-status"
                  valid={confirmationValid}
                  invalid={confirmationInvalid || Boolean(errors.confirmPassword)}
                  message={
                    confirmationValid
                      ? t("users.form.password.match")
                      : (errors.confirmPassword?.message ??
                        (confirmationInvalid
                          ? t("users.form.password.mismatch")
                          : t("users.form.password.reenter")))
                  }
                />
              </Field>
            </div>
          ) : null}
        </FormSection>

        <FormSection variant="card" icon={ShieldCheck} title={`02 · ${t("users.form.sections.access")}`} description={t("users.form.design.access")}>
          <div className="grid gap-3 sm:grid-cols-3">
            <Controller
              control={control}
              name="active"
              render={({ field }) => (
                <SwitchField
                  id="active"
                  label={<>{t("users.form.fields.active")}: {t(field.value ? "users.enums.status.active" : "users.enums.status.inactive")}</>}
                  checked={field.value}
                  onCheckedChange={field.onChange}
                  onBlur={field.onBlur}
                  ref={field.ref}
                />
              )}
            />
            <Controller
              control={control}
              name="branch"
              render={({ field }) => (
                <Field label={t("users.form.fields.branch")} required error={errors.branch?.id?.message}>
                  <SearchableSelect
                    id="branch"
                    value={field.value.id ? String(field.value.id) : ""}
                    disabled={
                      branchesQuery.isLoading ||
                      branchSelectOptions.length === 0 ||
                      !canSelectAnyBranch
                    }
                    placeholder={
                      branchesQuery.isLoading
                        ? t("users.form.placeholders.branchLoading")
                        : t("users.form.placeholders.branch")
                    }
                    searchPlaceholder={t("users.form.placeholders.branchSearch")}
                    onValueChange={(value) => {
                      if (!canSelectAnyBranch) return;
                      const branch = branches.find((item) => item.id === Number(value));
                      field.onChange({
                        id: branch?.id ?? 0,
                        name: branch?.name ?? "",
                      });
                    }}
                    options={branchSelectOptions}
                    mobileSheet
                  />
                </Field>
              )}
            />
            <Controller
              control={control}
              name="role"
              render={({ field }) => (
                <Field label={t("users.form.fields.role")} required error={errors.role?.id?.message}>
                  <SearchableSelect
                    id="role"
                    value={field.value.id ? String(field.value.id) : ""}
                    disabled={rolesQuery.isLoading || roles.length === 0}
                    placeholder={
                      rolesQuery.isLoading
                        ? t("users.form.placeholders.roleLoading")
                        : t("users.form.placeholders.role")
                    }
                    searchPlaceholder={t("users.form.placeholders.roleSearch")}
                    onValueChange={(value) => {
                      const role = roles.find((item) => Number(item.roleId) === Number(value));
                      field.onChange({ id: Number(role?.roleId ?? 0), name: role?.name ?? "" });
                    }}
                    options={roles.map((role) => ({ value: String(role.roleId), label: role.name }))}
                    mobileSheet
                  />
                </Field>
              )}
            />
          </div>
          {selectorError ? (
            <p className="text-sm text-destructive">
              {t("users.form.errors.loadAccessOptions", {
                message: normalizeApiError(selectorError).message,
              })}
            </p>
          ) : null}
          {noOptions ? (
            <p className="text-sm text-muted-foreground">{t("users.form.errors.noAccessOptions")}</p>
          ) : null}
        </FormSection>

        <FormSection variant="card" icon={Clock} title={`03 · ${t("users.form.sections.loginHours")}`} description={t("users.form.design.loginHours")}>
          <Controller
            control={control}
            name="restrictLoginHours"
            render={({ field }) => (
              <SwitchField
                id="restrictLoginHours"
                label={t("users.form.fields.restrictLoginHours")}
                description={t("users.form.fields.restrictLoginHoursHint")}
                checked={field.value}
                onCheckedChange={(checked) => {
                  field.onChange(checked);
                  if (checked) {
                    if (!getValues("startTime")) setValue("startTime", DEFAULT_DAY_START);
                    if (!getValues("endTime")) setValue("endTime", DEFAULT_DAY_END);
                  }
                }}
                onBlur={field.onBlur}
                ref={field.ref}
              />
            )}
          />
          {restrictLoginHours ? (
            <div className="space-y-4">
              <Controller
                control={control}
                name="loginScheduleMode"
                render={({ field }) => (
                  <ChoiceTiles
                    id="loginScheduleMode"
                    value={field.value}
                    options={scheduleModeOptions}
                    onValueChange={(value: LoginScheduleMode) => {
                      field.onChange(value);
                      if (value === "everyday") {
                        const firstEnabled = daySchedules.find((row) => row.enabled);
                        setValue("startTime", firstEnabled?.startTime || getValues("startTime") || DEFAULT_DAY_START);
                        setValue("endTime", firstEnabled?.endTime || getValues("endTime") || DEFAULT_DAY_END);
                      }
                    }}
                    aria-label={t("users.form.fields.scheduleMode")}
                  />
                )}
              />

              {loginScheduleMode === "everyday" ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field
                    label={t("users.form.fields.startTime")}
                    htmlFor="startTime"
                    required
                    error={errors.startTime?.message}
                    errorId="startTime-error"
                  >
                    <Input
                      id="startTime"
                      type="time"
                      {...register("startTime")}
                      aria-invalid={Boolean(errors.startTime)}
                      aria-describedby={errors.startTime ? "startTime-error" : undefined}
                    />
                  </Field>
                  <Field
                    label={t("users.form.fields.endTime")}
                    htmlFor="endTime"
                    required
                    error={errors.endTime?.message}
                    errorId="endTime-error"
                  >
                    <Input
                      id="endTime"
                      type="time"
                      {...register("endTime")}
                      aria-invalid={Boolean(errors.endTime)}
                      aria-describedby={errors.endTime ? "endTime-error" : undefined}
                    />
                  </Field>
                </div>
              ) : (
                <fieldset className="space-y-3">
                  <legend className="text-sm font-medium">{t("users.form.fields.weekdayHours")}</legend>
                  {errors.daySchedules?.message || errors.daySchedules?.root?.message ? (
                    <p className="text-sm text-destructive">
                      {errors.daySchedules.message ?? errors.daySchedules.root?.message}
                    </p>
                  ) : null}
                  <div className="space-y-2">
                    {daySchedules.map((row, index) => (
                      <div
                        key={row.day}
                        className="grid gap-3 rounded-lg border border-border px-3 py-3 sm:grid-cols-[minmax(0,8rem)_auto_1fr_1fr] sm:items-end"
                      >
                        <div className="flex items-center gap-3">
                          <Switch
                            id={`daySchedules.${index}.enabled`}
                            checked={row.enabled}
                            onCheckedChange={(checked) => {
                              setValue(`daySchedules.${index}.enabled`, checked, { shouldValidate: true });
                              if (checked) {
                                if (!row.startTime) {
                                  setValue(`daySchedules.${index}.startTime`, DEFAULT_DAY_START, {
                                    shouldValidate: true,
                                  });
                                }
                                if (!row.endTime) {
                                  setValue(`daySchedules.${index}.endTime`, DEFAULT_DAY_END, {
                                    shouldValidate: true,
                                  });
                                }
                              }
                            }}
                            aria-label={t(`users.form.weekdays.${row.day}`)}
                          />
                          <Label htmlFor={`daySchedules.${index}.enabled`} className="font-medium">
                            {t(`users.form.weekdays.${row.day}`)}
                          </Label>
                        </div>
                        <div className="hidden sm:block" />
                        <Field
                          label={t("users.form.fields.startTime")}
                          htmlFor={`daySchedules.${index}.startTime`}
                          required={row.enabled}
                          error={errors.daySchedules?.[index]?.startTime?.message}
                          errorId={`daySchedules.${index}.startTime-error`}
                        >
                          <Input
                            id={`daySchedules.${index}.startTime`}
                            type="time"
                            disabled={!row.enabled}
                            {...register(`daySchedules.${index}.startTime`)}
                            aria-invalid={Boolean(errors.daySchedules?.[index]?.startTime)}
                            aria-describedby={
                              errors.daySchedules?.[index]?.startTime
                                ? `daySchedules.${index}.startTime-error`
                                : undefined
                            }
                          />
                        </Field>
                        <Field
                          label={t("users.form.fields.endTime")}
                          htmlFor={`daySchedules.${index}.endTime`}
                          required={row.enabled}
                          error={errors.daySchedules?.[index]?.endTime?.message}
                          errorId={`daySchedules.${index}.endTime-error`}
                        >
                          <Input
                            id={`daySchedules.${index}.endTime`}
                            type="time"
                            disabled={!row.enabled}
                            {...register(`daySchedules.${index}.endTime`)}
                            aria-invalid={Boolean(errors.daySchedules?.[index]?.endTime)}
                            aria-describedby={
                              errors.daySchedules?.[index]?.endTime
                                ? `daySchedules.${index}.endTime-error`
                                : undefined
                            }
                          />
                        </Field>
                      </div>
                    ))}
                  </div>
                </fieldset>
              )}
            </div>
          ) : null}
        </FormSection>
      </FormBody>

      <FormFooter
        error={externalError}
        submitLabel={submitLabel}
        isSubmitting={isSubmitting}
        submitDisabled={selectorsLoading || noOptions}
        onCancel={onCancel}
      />
    </form>
  );
}

function passwordFieldClassName(valid: boolean, invalid: boolean): string | undefined {
  if (valid) {
    return "border-emerald-600 focus-visible:border-emerald-600 focus-visible:ring-emerald-600/20";
  }
  if (invalid) {
    return "border-destructive focus-visible:border-destructive focus-visible:ring-destructive/20";
  }
  return undefined;
}

function PasswordStatus({
  id,
  valid,
  invalid,
  message,
}: {
  id: string;
  valid: boolean;
  invalid: boolean;
  message: string;
}) {
  const Icon = valid ? CheckCircle2 : invalid ? XCircle : null;

  return (
    <p
      id={id}
      aria-live="polite"
      className={cn(
        "flex items-center gap-1.5 text-xs",
        valid && "text-emerald-600 dark:text-emerald-400",
        invalid && "text-destructive",
        !valid && !invalid && "text-muted-foreground",
      )}
    >
      {Icon ? <Icon className="size-3.5 shrink-0" aria-hidden /> : null}
      {message}
    </p>
  );
}

function Field({
  label,
  htmlFor,
  required,
  error,
  errorId,
  children,
}: {
  label: string;
  htmlFor?: string;
  required?: boolean;
  error?: string;
  errorId?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1">
      <Label htmlFor={htmlFor}>
        {label}
        {required ? <span className="text-destructive"> *</span> : null}
      </Label>
      {children}
      {error ? <p id={errorId} className="text-sm text-destructive">{error}</p> : null}
    </div>
  );
}
