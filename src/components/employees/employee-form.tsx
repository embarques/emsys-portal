"use client";

import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { employeeFormSchema } from "@/lib/employees/schemas/employee.schema";
import { getEmployeeTitleOptions } from "@/lib/employee-titles/utils/title-options";
import { formatBranchFilterLabel } from "@/lib/branches/display";
import { useAllBranchOptions } from "@/lib/branches/hooks/use-branches";
import { useCanSelectAnyBranch } from "@/lib/branches/hooks/use-can-select-any-branch";
import { resolveUserBranchRef } from "@/lib/branches/user-branch";
import { MapPin, Phone, Plus, Pencil, User as UserIcon } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { PermissionGuard } from "@/lib/auth/guards/permission-guard";
import { useAuth } from "@/lib/auth/hooks/use-auth";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { EmployeeDepartmentDialog } from "@/components/employee-departments/employee-department-dialog";
import { EmployeeTitleDialog } from "@/components/employee-titles/employee-title-dialog";
import { useDepartmentWorkspace } from "@/lib/employee-departments/hooks/use-department-workspace";
import { useTitleWorkspace } from "@/lib/employee-titles/hooks/use-title-workspace";
import { UserForm } from "@/components/users/user-form";
import { FieldEntityActions, fieldEntityActionClassName } from "@/components/forms/field-entity-actions";
import { useFeedback } from "@/components/app-shell/feedback-provider";
import { useFormEnterNavigation } from "@/hooks/use-form-enter-navigation";
import { AddressAutocompleteInput } from "@/components/addresses/address-autocomplete-input";
import { FormBody, FormFooter, FormSection } from "@/components/forms/form-shell";
import { PhoneListEditor } from "@/components/phones/phone-list-editor";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { DateInput } from "@/components/ui/date-input";
import { employeeDateToInputValue, isEmployeeEndDateBeforeToday } from "@/lib/employees/utils/employee-date";
import { SwitchField } from "@/components/ui/switch-field";
import { YesNoChoiceField } from "@/components/ui/choice-field";
import { Label } from "@/components/ui/label";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { normalizeApiError } from "@/lib/api/axios";
import { createSecondaryFirebaseUser } from "@/lib/auth/firebase/firebase-user-admin";
import { useTranslation } from "@/lib/i18n";
import { useCreateUser, useCurrentUser, useUpdateUser, useUserPicker } from "@/lib/users/hooks/use-users";
import { useIsGoogleMapsConfigured } from "@/lib/company/hooks/use-current-company";
import { createEmptyUserForm, type User, type UserFormValues, userToFormValues } from "@/lib/users/types";
import {
  areEmployeeFormValuesEquivalent,
  createEmptyEmployeeForm,
  type EmployeeAddress,
  type EmployeeFormValues,
} from "@/lib/employees/types";
import type { ParsedPlaceAddress } from "@/lib/customers/types";

type EmployeeFormProps = {
  initialValues?: EmployeeFormValues;
  isEditing?: boolean;
  submitLabel: string;
  isSubmitting?: boolean;
  externalError?: string | null;
  /** Render on/off settings as "No" / "Yes" buttons instead of switches. */
  binaryControl?: "switch" | "buttons";
  onSubmit: (values: EmployeeFormValues) => void | Promise<void>;
  onCancel: () => void;
};

export function EmployeeForm({
  initialValues,
  isEditing = false,
  submitLabel,
  isSubmitting = false,
  externalError = null,
  binaryControl = "switch",
  onSubmit,
  onCancel,
}: EmployeeFormProps) {
  const { t } = useTranslation();
  const googleMapsConfigured = useIsGoogleMapsConfigured();
  const { notifyAdded } = useFeedback();
  const { hasPermission } = useAuth();
  const { canSelectAnyBranch } = useCanSelectAnyBranch();
  const currentUserQuery = useCurrentUser();
  const canLink = hasPermission(PERMISSIONS.employeeUserLink.name, PERMISSIONS.employeeUserLink.resourceType) && hasPermission(PERMISSIONS.usersView.name, PERMISSIONS.usersView.resourceType);
  const createUserMutation = useCreateUser();
  const updateUserMutation = useUpdateUser();
  const branchesQuery = useAllBranchOptions();
  const { control, reset, setValue, getValues, handleSubmit, formState: { dirtyFields, errors } } = useForm<EmployeeFormValues>({
    defaultValues: initialValues ?? createEmptyEmployeeForm(),
    resolver: zodResolver(employeeFormSchema),
  });
  const previousInitialValues = useRef(initialValues);
  const values = useWatch({ control }) as EmployeeFormValues;
  const usersQuery = useUserPicker(200, {
    active: true,
    enabled: canLink,
    branchId: canSelectAnyBranch ? undefined : values.branch?.id,
  });
  const departmentEditor = useDepartmentWorkspace({
    onSaved: (item) => setValue("department", item.name, { shouldDirty: true, shouldValidate: true }),
  });
  const titleEditor = useTitleWorkspace({
    onSaved: (item) => setValue("title", item.name, { shouldDirty: true, shouldValidate: true }),
  });
  const departmentsQuery = departmentEditor.query;
  const titlesQuery = titleEditor.query;
  // Employee references are names; never guess an ID when catalog names collide.
  const selectedDepartments = (departmentsQuery.data ?? []).filter((item) => item.name === values.department);
  const selectedTitles = (titlesQuery.data ?? []).filter((item) => item.name === values.title);

  const [manualAddressEntry, setManualAddressEntry] = useState(false);
  const [createUserOpen, setCreateUserOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [createUserError, setCreateUserError] = useState<string | null>(null);
  const handleEnterNavigation = useFormEnterNavigation();

  useEffect(() => {
    const previous = previousInitialValues.current;
    if (initialValues === previous || (initialValues && previous && areEmployeeFormValuesEquivalent(initialValues, previous))) {
      return;
    }
    previousInitialValues.current = initialValues;
    // Catalog renames refresh the employee from the API while the form is open.
    reset(initialValues ?? createEmptyEmployeeForm(), {
      keepDirtyValues: isEditing && Object.keys(dirtyFields).length > 0,
    });
    if (!isEditing) setManualAddressEntry(false);
  }, [dirtyFields, initialValues, isEditing, reset]);

  const branches = useMemo(() => branchesQuery.data ?? [], [branchesQuery.data]);
  const userBranchRef = resolveUserBranchRef(currentUserQuery.data?.branch, branches);

  useEffect(() => {
    if (isEditing) return;

    if (!canSelectAnyBranch && userBranchRef) {
      setValue(
        "branch",
        { id: userBranchRef.id, code: userBranchRef.code, name: userBranchRef.name },
        { shouldDirty: false, shouldValidate: true },
      );
      return;
    }

    const current = getValues("branch");
    if (current.id > 0) return;
    if (!userBranchRef) return;
    setValue(
      "branch",
      { id: userBranchRef.id, code: userBranchRef.code, name: userBranchRef.name },
      { shouldDirty: false, shouldValidate: true },
    );
  }, [canSelectAnyBranch, getValues, isEditing, setValue, userBranchRef]);

  const departmentOptions = useMemo(() => {
    const names = (departmentsQuery.data ?? []).filter((item) => item.active).map((item) => item.name);
    return Array.from(new Set([...names, values.department].filter(Boolean))).map((name) => ({ value: name, label: name }));
  }, [departmentsQuery.data, values.department]);

  const titleOptions = useMemo(
    () => getEmployeeTitleOptions(titlesQuery.data ?? [], values.title),
    [titlesQuery.data, values.title],
  );


  const branchOptions = useMemo(() => {
    if (canSelectAnyBranch) {
      const selected = values.branch;
      const items =
        selected.id && !branches.some((branch) => branch.id === selected.id)
          ? [selected, ...branches]
          : branches;
      return items.map((branch) => ({
        value: String(branch.id),
        label: formatBranchFilterLabel(branch),
      }));
    }

    const locked =
      (values.branch.id > 0 ? values.branch : null) ??
      (userBranchRef
        ? { id: userBranchRef.id, code: userBranchRef.code, name: userBranchRef.name }
        : null);
    return locked
      ? [
          {
            value: String(locked.id),
            label: formatBranchFilterLabel(locked),
          },
        ]
      : [];
  }, [branches, canSelectAnyBranch, userBranchRef, values.branch]);
  const users = useMemo(() => usersQuery.data?.items ?? [], [usersQuery.data?.items]);
  const userOptions = useMemo(() => {
    const selectedUser = values.user;
    const userItems =
      selectedUser && !users.some((user) => user.id === selectedUser.id)
        ? [selectedUser, ...users]
        : users;

    return [
      { value: "", label: t("employees.form.fields.noUser") },
      ...userItems.map((user) => ({
        value: String(user.id),
        label: user.email ? `${user.name} · ${user.email}` : user.name,
      })),
    ];
  }, [t, users, values.user]);

  const createUserInitialValues = useMemo<UserFormValues>(
    () => ({
      ...createEmptyUserForm(),
      email: values.email.trim(),
      name: values.name.trim(),
      branch: values.branch.id
        ? { id: values.branch.id, name: values.branch.name }
        : { id: 0, name: "" },
    }),
    [values.branch.id, values.branch.name, values.email, values.name],
  );

  function updateField<K extends keyof EmployeeFormValues>(key: K, value: EmployeeFormValues[K]) {
    setValue<keyof EmployeeFormValues>(key, value, { shouldDirty: true, shouldValidate: true });
  }

  function updateEndDate(next: string) {
    updateField("endDate", next);
    if (isEmployeeEndDateBeforeToday(next)) {
      updateField("active", false);
    }
  }

  function updateAddressField<K extends keyof EmployeeAddress>(key: K, value: EmployeeAddress[K]) {
    updateField("address", { ...getValues("address"), [key]: value });
  }

  function applyPlaceToAddress(place: ParsedPlaceAddress) {
    const current = getValues("address");
    updateField("address", {
      ...current,
      address1: place.address1 || current.address1,
      city: place.city || current.city,
      state: place.state || current.state,
      zipcode: place.zipcode || current.zipcode,
      country: place.country || current.country,
    });
  }

  function updateBranch(id: string) {
    if (!canSelectAnyBranch) return;
    const branch = branches.find((item) => String(item.id) === id);
    if (branch) updateField("branch", { id: branch.id, code: branch.code, name: branch.name });
  }

  function updateUser(userId: string) {
    const user =
      users.find((entry) => String(entry.id) === userId) ??
      (values.user && String(values.user.id) === userId ? values.user : null);
    updateField("user", user ? { ...user } : null);
  }

  function selectCreatedUser(user: User) {
    updateField("user", user);
  }

  async function createUser(values: UserFormValues) {
    setCreateUserError(null);

    try {
      const uid = await createSecondaryFirebaseUser(values.email, values.password);
      try {
        const next = await createUserMutation.mutateAsync({ values, uid });
        selectCreatedUser(next);
        notifyAdded(t("users.entity"), next.name);
        setCreateUserOpen(false);
      } catch (apiError) {
        throw new Error(
          t("users.errors.firebasePartialCreate", {
            message: normalizeApiError(apiError).message,
          }),
        );
      }
    } catch (error) {
      setCreateUserError(normalizeApiError(error).message);
    }
  }

  async function saveUser(values: UserFormValues) {
    if (!editingUser) return;

    setCreateUserError(null);
    try {
      const next = await updateUserMutation.mutateAsync({ userId: editingUser.id, values });
      selectCreatedUser(next);
      setCreateUserOpen(false);
      setEditingUser(null);
    } catch (error) {
      setCreateUserError(normalizeApiError(error).message);
    }
  }

  function openCreateUser() {
    setEditingUser(null);
    setCreateUserError(null);
    setCreateUserOpen(true);
  }

  function openEditUser() {
    if (!values.user) return;
    setEditingUser(values.user);
    setCreateUserError(null);
    setCreateUserOpen(true);
  }

  function updateCreateUserOpen(open: boolean) {
    if (!open && (createUserMutation.isPending || updateUserMutation.isPending)) return;
    setCreateUserOpen(open);
    if (!open) {
      setCreateUserError(null);
      setEditingUser(null);
    }
  }

  const validationError =
    errors.startDate?.message || errors.endDate?.message || errors.name?.message || errors.department?.message || errors.title?.message || errors.branch?.message;

  return (
    <>
      <form onSubmit={handleSubmit(data => onSubmit(canLink && initialValues?.user && !data.user
        ? { ...data, clearUserLink: true } : data))} onKeyDown={handleEnterNavigation} className="flex min-h-0 flex-1 flex-col">
        <FormBody workflow isBusy={isSubmitting}>
        <div className="grid items-start gap-5 @4xl:grid-cols-2">
            {departmentsQuery.isError || titlesQuery.isError || branchesQuery.isError ? (
              <p role="alert" className="text-sm text-destructive @4xl:col-span-2">{normalizeApiError(departmentsQuery.error || titlesQuery.error || branchesQuery.error).message}</p>
            ) : null}
            <FormSection variant="card" className="@4xl:row-span-2" icon={UserIcon} title={`01 · ${t("employees.form.sections.employee")}`} description={t("employees.form.design.employee")}>
              <div className="space-y-2.5">
                <div className="space-y-1">
                  <Label htmlFor="name">
                    {t("employees.form.fields.name")} <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    id="name"
                    value={values.name}
                    onChange={(event) => updateField("name", event.target.value)}
                    placeholder={t("employees.form.placeholders.name")}
                    required
                  />
                </div>

                <div className="space-y-1">
                  <Label htmlFor="branch-portal">
                    {t("employees.form.fields.branch")} <span className="text-destructive">*</span>
                  </Label>
                  <SearchableSelect
                    id="branch-portal"
                    value={values.branch.id ? String(values.branch.id) : ""}
                    onValueChange={updateBranch}
                    searchPlaceholder={t("employees.form.placeholders.branchSearch")}
                    required
                    options={branchOptions}
                    disabled={branchesQuery.isLoading || !canSelectAnyBranch}
                    mobileSheet
                  />
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-1">
                      <Label htmlFor="department">
                        {t("employees.form.fields.department")} <span className="text-destructive">*</span>
                      </Label>
                      <div className="flex items-center gap-1">
                        <PermissionGuard permission={PERMISSIONS.employeeDepartmentsCreate}>
                          <Button type="button" variant="ghost" size="sm" className={fieldEntityActionClassName}
                            disabled={isSubmitting || departmentEditor.busy} onClick={() => departmentEditor.edit(null)}>
                            <Plus className="size-3.5" />{t("common.actions.add")}
                          </Button>
                        </PermissionGuard>
                        <PermissionGuard permission={PERMISSIONS.employeeDepartmentsUpdate}>
                          <Button type="button" variant="ghost" size="sm" className={fieldEntityActionClassName}
                            disabled={isSubmitting || departmentEditor.busy || departmentsQuery.isFetching || departmentsQuery.isError || selectedDepartments.length !== 1}
                            onClick={() => { if (selectedDepartments.length === 1) departmentEditor.edit(selectedDepartments[0]); }}>
                            <Pencil className="size-3.5" />{t("common.actions.edit")}
                          </Button>
                        </PermissionGuard>
                      </div>
                    </div>
                    <SearchableSelect
                      id="department"
                      value={values.department}
                      onValueChange={(next) => updateField("department", next)}
                      searchPlaceholder={t("employees.form.placeholders.departmentSearch")}
                      required
                      options={departmentOptions}
                      disabled={departmentsQuery.isLoading}
                      mobileSheet
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-1">
                      <Label htmlFor="title">
                        {t("employees.form.fields.title")} <span className="text-destructive">*</span>
                      </Label>
                      <div className="flex items-center gap-1">
                        <PermissionGuard permission={PERMISSIONS.employeeTitlesCreate}>
                          <Button type="button" variant="ghost" size="sm" className={fieldEntityActionClassName}
                            disabled={isSubmitting || titleEditor.busy} onClick={() => titleEditor.edit(null)}>
                            <Plus className="size-3.5" />{t("common.actions.add")}
                          </Button>
                        </PermissionGuard>
                        <PermissionGuard permission={PERMISSIONS.employeeTitlesUpdate}>
                          <Button type="button" variant="ghost" size="sm" className={fieldEntityActionClassName}
                            disabled={isSubmitting || titleEditor.busy || titlesQuery.isFetching || titlesQuery.isError || selectedTitles.length !== 1}
                            onClick={() => { if (selectedTitles.length === 1) titleEditor.edit(selectedTitles[0]); }}>
                            <Pencil className="size-3.5" />{t("common.actions.edit")}
                          </Button>
                        </PermissionGuard>
                      </div>
                    </div>
                    <SearchableSelect
                      id="title"
                      value={values.title}
                      onValueChange={(next) => updateField("title", next)}
                      searchPlaceholder={t("employees.form.placeholders.titleSearch")}
                      required
                      options={titleOptions}
                      disabled={titlesQuery.isLoading}
                      mobileSheet
                    />
                  </div>
                </div>

                {binaryControl === "buttons" ? (
                  <YesNoChoiceField
                    id="active"
                    label={t("employees.form.fields.active")}
                    checked={values.active}
                    onCheckedChange={(checked) => updateField("active", checked)}
                  />
                ) : (
                  <SwitchField
                    id="active"
                    label={<>{t("employees.form.fields.active")}: {t(values.active ? "employees.enums.status.active" : "employees.enums.status.inactive")}</>}
                    checked={values.active}
                    onCheckedChange={(checked) => updateField("active", checked)}
                  />
                )}

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1">
                    <Label htmlFor="startDate">{t("employees.form.fields.startDate")}</Label>
                    <DateInput
                      id="startDate"
                      value={employeeDateToInputValue(values.startDate)}
                      onChange={(event) => updateField("startDate", event.target.value)}
                      aria-invalid={Boolean(errors.startDate)}
                    />
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor="endDate">{t("employees.form.fields.endDate")}</Label>
                    <DateInput
                      id="endDate"
                      value={employeeDateToInputValue(values.endDate)}
                      onChange={(event) => updateEndDate(event.target.value)}
                      aria-invalid={Boolean(errors.endDate)}
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <Label htmlFor="userId">{t("employees.form.fields.user")}</Label>
                    {canLink && hasPermission("canCreateUser", "user") && <FieldEntityActions
                      hasSelection={Boolean(values.user)}
                      onAdd={openCreateUser}
                      onEdit={hasPermission("canUpdateUser", "user") ? openEditUser : undefined}
                      disabled={usersQuery.isLoading}
                    />}
                    {canLink && values.user && !hasPermission("canCreateUser", "user") && hasPermission("canUpdateUser", "user") && (
                      <Button type="button" variant="ghost" size="sm" onClick={openEditUser}>{t("common.actions.edit")}</Button>
                    )}
                  </div>
                  <div className="min-w-0 w-full">
                    <SearchableSelect
                      id="userId"
                      value={values.user ? String(values.user.id) : ""}
                      onValueChange={updateUser}
                      placeholder={t("employees.form.fields.noUser")}
                      searchPlaceholder={t("employees.form.placeholders.userSearch")}
                      options={userOptions}
                      disabled={!canLink || usersQuery.isLoading}
                      className="w-full"
                      mobileSheet
                    />
                    {!canLink && <p className="text-xs text-muted-foreground">{t("employees.link.ask")}</p>}
                  </div>
                </div>
              </div>
            </FormSection>

          <FormSection
            variant="card"
            icon={MapPin}
            title={`02 · ${t("employees.form.sections.address")}`} description={t("employees.form.design.address")}
            action={
              <button
                type="button"
                className="text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                onClick={() => setManualAddressEntry((current) => !current)}
              >
                {manualAddressEntry ? t("common.address.useGoogle") : t("common.address.useManual")}
              </button>
            }
          >
            <div className="space-y-2.5">
              <div className="flex items-end gap-2">
                <div className="min-w-0 w-full flex-1 space-y-1">
                  <Label htmlFor="address-address1" className="text-xs text-muted-foreground">
                    {t("employees.form.fields.address1")}
                  </Label>
                  <AddressAutocompleteInput
                    id="address-address1"
                    value={values.address.address1}
                    onValueChange={(value) => updateAddressField("address1", value)}
                    onPlaceSelected={applyPlaceToAddress}
                    placeholder={t("employees.form.placeholders.address1")}
                    allowManualEntry
                    className="w-full"
                    manualEntry={manualAddressEntry}
                    onManualEntryChange={setManualAddressEntry}
                    manualEntryTogglePosition="none"
                  />
                </div>
                <div className="w-24 shrink-0 space-y-1 sm:w-32">
                  <Label htmlFor="address-apartment" className="text-xs text-muted-foreground">
                    {t("employees.form.fields.apartment")}
                  </Label>
                  <Input
                    id="address-apartment"
                    value={values.address.apartment}
                    onChange={(event) => updateAddressField("apartment", event.target.value)}
                    placeholder={t("employees.form.placeholders.apartment")}
                  />
                </div>
              </div>

              <div className="space-y-1">
                <Input
                  id="address-address2"
                  value={values.address.address2}
                  onChange={(event) => updateAddressField("address2", event.target.value)}
                  placeholder={t("employees.form.placeholders.address2")}
                  autoComplete="off"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <div className="space-y-1">
                  <Label htmlFor="address-city" className="text-xs text-muted-foreground">
                    {t("employees.form.fields.city")}
                  </Label>
                  <Input
                    id="address-city"
                    value={values.address.city}
                    onChange={(event) => updateAddressField("city", event.target.value)}
                    placeholder={t("employees.form.placeholders.city")}
                    disabled={googleMapsConfigured && !manualAddressEntry}
                    readOnly={googleMapsConfigured && !manualAddressEntry}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="address-state" className="text-xs text-muted-foreground">
                    {t("employees.form.fields.state")}
                  </Label>
                  <Input
                    id="address-state"
                    value={values.address.state}
                    onChange={(event) => updateAddressField("state", event.target.value.toUpperCase())}
                    placeholder={t("employees.form.placeholders.state")}
                    disabled={googleMapsConfigured && !manualAddressEntry}
                    readOnly={googleMapsConfigured && !manualAddressEntry}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="address-zipcode" className="text-xs text-muted-foreground">
                    {t("employees.form.fields.zipcode")}
                  </Label>
                  <Input
                    id="address-zipcode"
                    autoComplete="postal-code"
                    value={values.address.zipcode}
                    onChange={(event) => updateAddressField("zipcode", event.target.value)}
                    placeholder={t("employees.form.placeholders.zipcode")}
                    disabled={googleMapsConfigured && !manualAddressEntry}
                    readOnly={googleMapsConfigured && !manualAddressEntry}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="address-country" className="text-xs text-muted-foreground">
                    {t("employees.form.fields.country")}
                  </Label>
                  <Input
                    id="address-country"
                    value={values.address.country}
                    onChange={(event) => updateAddressField("country", event.target.value.toUpperCase())}
                    placeholder={t("employees.form.placeholders.country")}
                    disabled={googleMapsConfigured && !manualAddressEntry}
                    readOnly={googleMapsConfigured && !manualAddressEntry}
                  />
                </div>
              </div>
            </div>
          </FormSection>

          <FormSection variant="card" icon={Phone} title={`03 · ${t("employees.form.sections.contact")}`} description={t("employees.form.design.contact")}>
            <div className="space-y-2.5">
              <PhoneListEditor
                idPrefix="employee-phone"
                phones={values.phones}
                compact
                onChange={(phones) => updateField("phones", phones)}
              />

              <div className="space-y-1">
                <Label htmlFor="email">{t("employees.form.fields.email")}</Label>
                <Input
                  id="email"
                  type="email"
                  value={values.email}
                  onChange={(event) => updateField("email", event.target.value)}
                  placeholder={t("employees.form.placeholders.email")}
                />
              </div>
            </div>
          </FormSection>
        </div>
      </FormBody>

        <FormFooter
          error={externalError || (validationError ? t(validationError) : undefined)}
          submitLabel={submitLabel}
          isSubmitting={isSubmitting}
          onCancel={onCancel}
        />
      </form>

      <EmployeeDepartmentDialog state={departmentEditor} />
      <EmployeeTitleDialog state={titleEditor} />

      <Dialog open={createUserOpen} onOpenChange={updateCreateUserOpen}>
        <DialogContent className="flex h-[100dvh] max-h-[100dvh] w-screen max-w-none flex-col gap-0 overflow-hidden rounded-none p-0 max-md:[&>button.absolute]:hidden sm:h-auto sm:max-h-[90vh] sm:w-full sm:max-w-3xl sm:rounded-xl">
          <DialogHeader className="shrink-0 border-b border-border px-5 py-4">
            <DialogTitle>
              {editingUser ? t("users.form.editTitle") : t("employees.dialogs.createUserTitle")}
            </DialogTitle>
            {!editingUser ? (
              <DialogDescription>{t("employees.dialogs.createUserDescription")}</DialogDescription>
            ) : null}
          </DialogHeader>
          <UserForm
            key={`${createUserOpen ? "open" : "closed"}-${editingUser?.id ?? "new"}`}
            initialValues={editingUser ? userToFormValues(editingUser) : createUserInitialValues}
            isEditing={Boolean(editingUser)}
            submitLabel={editingUser ? t("common.actions.saveChanges") : t("users.actions.add")}
            isSubmitting={createUserMutation.isPending || updateUserMutation.isPending}
            externalError={createUserError}
            onSubmit={editingUser ? saveUser : createUser}
            onCancel={() => updateCreateUserOpen(false)}
          />
        </DialogContent>
      </Dialog>
    </>
  );
}
