"use client";

import { useSearchParams } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { FilePenLine } from "lucide-react";

import { CloseoutRolloverDialog } from "@/components/accounting/closeout-rollover-dialog";
import {
  CatalogDataTable,
  CatalogTablePagination,
  CatalogTableToolbar,
} from "@/components/app-shell/catalog-table-toolbar";
import { PageHeader } from "@/components/app-shell/page-header";
import { TableSelectionToolbar } from "@/components/app-shell/table-selection-toolbar";
import { useColumnVisibility } from "@/components/app-shell/use-column-visibility";
import { ChangeRequestChangesPanel } from "@/components/change-requests/change-request-changes-panel";
import { ChangeRequestRecordHeading } from "@/components/change-requests/change-request-record-heading";
import { CustomerForm } from "@/components/customers/customer-form";
import {
  CompactActionDialogBody,
  CompactActionDialogContent,
  CompactActionDialogFooter,
  CompactActionDialogHeader,
} from "@/components/forms/compact-action-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { isCloseoutRequired } from "@/lib/accounting/daily-income/closeout-required";
import { normalizeApiError } from "@/lib/api/axios";
import { formatAuditDateTime } from "@/lib/audit/display";
import { useAuth } from "@/lib/auth/hooks/use-auth";
import type { ChangeRequest, ChangeResource, NewChange } from "@/lib/change-requests/api";
import {
  useCancelChange,
  useChangeRequest,
  useChangeRequestsTable,
  useChangeTarget,
  useReviewChange,
  useSubmitChange,
} from "@/lib/change-requests/hooks";
import {
  canAccessChangeRequests,
  canApproveChange,
  canEditDirectly,
  canSubmitChangeRequest,
} from "@/lib/change-requests/permissions";
import {
  CHANGE_RESOURCES,
  changeRequestFormSchema,
  changeReviewSchema,
  type ChangeRequestFormValues,
} from "@/lib/change-requests/schemas/change-request.schema";
import { buildChangeCommand, canRequestChange } from "@/lib/change-requests/utils/commands";
import { summarizeChangeRequestDiff } from "@/lib/change-requests/utils/display";
import { buildCustomerChangePayload } from "@/lib/customers/api/customers-api";
import { useCustomer } from "@/lib/customers/hooks/use-customers";
import { customerToFormValues, type CustomerFormValues } from "@/lib/customers/types";
import { useTranslation } from "@/lib/i18n";
import type { DataTableColumn } from "@/lib/table/types";
import { createRandomId } from "@/lib/utils/id";
import { cn } from "@/lib/utils";

export function ChangeRequestsWorkspace() {
  const { companyId, user, email, roleId, permissions } = useAuth();
  const search = useSearchParams();
  const grants = permissions.map(value => `${value.resourceType}:${value.name}`).sort().join("|");
  const deepLinkKey = `${search.get("resourceType") ?? ""}:${search.get("resourceId") ?? ""}:${search.get("action") ?? ""}`;
  return (
    <Workspace
      key={`${companyId}:${user?.uid ?? email}:${roleId}:${grants}:${deepLinkKey}`}
      initialResource={CHANGE_RESOURCES.find((value) => value === search.get("resourceType")) ?? "pickup"}
      initialID={search.get("resourceId") ?? ""}
      initialAction={search.get("action") === "VOID" ? "VOID" : "UPDATE"}
    />
  );
}

function Workspace({
  initialResource,
  initialID,
  initialAction,
}: {
  initialResource: ChangeResource;
  initialID: string;
  initialAction: "UPDATE" | "VOID";
}) {
  const { hasPermission, user } = useAuth();
  const { t } = useTranslation();
  const text = (key: string) => t(`accounting.changeRequests.${key}`);
  const list = useChangeRequestsTable();
  const submit = useSubmitChange();
  const review = useReviewChange();
  const cancel = useCancelChange();
  const [reviewing, setReviewing] = useState<ChangeRequest | null>(null);
  const [closeoutRetry, setCloseoutRetry] = useState<{ reason: string } | null>(null);
  const [requestId, setRequestId] = useState(createRandomId);
  const [customerEditorOpen, setCustomerEditorOpen] = useState(false);
  const [customerProposal, setCustomerProposal] = useState<Record<string, unknown> | null>(null);
  const [submitNotice, setSubmitNotice] = useState(false);
  const pendingCommand = useRef<NewChange | null>(null);
  const submitting = useRef(false);
  const reviewingPending = useRef(false);
  const cancellingPending = useRef(false);
  /** Compose only when opened from a record deep link; cleared after a successful submit. */
  const [lookup, setLookup] = useState<{ resourceType: ChangeResource; resourceId: string } | null>(
    initialID ? { resourceType: initialResource, resourceId: initialID } : null,
  );
  const form = useForm<ChangeRequestFormValues>({
    resolver: zodResolver(changeRequestFormSchema),
    defaultValues: {
      resourceType: initialResource,
      resourceId: initialID,
      action: initialResource === "journal" ? "VOID" : initialAction,
      reason: "",
      text: "",
    },
  });
  const reviewForm = useForm<{ reason: string }>({ resolver: zodResolver(changeReviewSchema), defaultValues: { reason: "" } });
  const [resource, rawId, action] = useWatch({ control: form.control, name: ["resourceType", "resourceId", "action"] });
  const id = rawId.trim();
  const reviewReason = useWatch({ control: reviewForm.control, name: "reason" });
  const lookupMatches = lookup?.resourceType === resource && lookup?.resourceId === id;
  const target = useChangeTarget(resource, id, lookupMatches);
  const context = lookupMatches && !target.isError && !target.isFetching ? target.data?.data : undefined;
  const customerQuery = useCustomer(resource === "customer" && context ? id : null, resource === "customer" && Boolean(context));
  const reviewDetail = useChangeRequest(reviewing?.id);
  const reviewingDetail = reviewDetail.data ?? reviewing;
  const journalUpdateReview = reviewingDetail?.resourceType === "journal" && reviewingDetail.action === "UPDATE";
  const canCreate = canSubmitChangeRequest(hasPermission);
  const canReview = canApproveChange(hasPermission);
  const editsDirectly = canEditDirectly(hasPermission);
  const canSubmit = canCreate && canRequestChange(context, resource, id, action) &&
    (resource !== "customer" || action !== "UPDATE" || Boolean(customerProposal));
  const currentUid = user?.uid ?? "";
  const dash = t("common.empty.dash");
  const { selectedIds, selectedRows, pageRowIds, setSelectedIds } = list.selection;
  const showCompose = Boolean(lookup) && canCreate;
  const composeHeadingRow = useMemo(
    () =>
      ({
        resourceType: resource,
        resourceId: id,
        originalValues: {},
        proposedChanges: {},
      }) as ChangeRequest,
    [resource, id],
  );

  function summarizeRowChanges(row: ChangeRequest) {
    return summarizeChangeRequestDiff(row, {
      voidLabel: text(row.resourceType === "journal" ? "journalCancellationSummary" : "voidSummary"),
      emptyLabel: text("changesUnavailable"),
      multiLabel: (count) => t("accounting.changeRequests.changesCount", { count }),
      labelFor: (labelKey) => {
        const key = `accounting.changeRequests.${labelKey}`;
        const label = t(key);
        return label === key ? labelKey : label;
      },
      purposeLabel: (code) => {
        const key = `orders.purposes.${code}`;
        const label = t(key);
        return label === key ? code : label;
      },
    });
  }

  const columns = useMemo<DataTableColumn<ChangeRequest>[]>(
    () => [
      {
        id: "status",
        label: text("columns.status"),
        sortField: "status",
        renderCell: (row) => (
          <StatusBadge status={row.status} label={text(row.status.toLowerCase())} />
        ),
      },
      {
        id: "resourceType",
        label: text("columns.resourceType"),
        sortField: "resourceType",
        renderCell: (row) => text(row.resourceType),
      },
      {
        id: "record",
        label: text("columns.record"),
        sortField: "resourceId",
        cellClassName: "min-w-[12rem]",
        renderCell: (row) => <ChangeRequestRecordHeading row={row} />,
      },
      {
        id: "action",
        label: text("columns.action"),
        sortField: "action",
        renderCell: (row) => text(changeRequestActionKey(row)),
      },
      {
        id: "changes",
        label: text("columns.changes"),
        cellClassName: "min-w-[14rem] max-w-[22rem]",
        truncateCell: false,
        renderCell: (row) => {
          const summary = summarizeRowChanges(row);
          return (
            <span className="line-clamp-2" title={summary}>
              {summary}
            </span>
          );
        },
      },
      {
        id: "reason",
        label: text("columns.reason"),
        cellClassName: "max-w-[18rem]",
        renderCell: (row) => (
          <span className="line-clamp-2" title={row.reason}>
            {row.reason || dash}
          </span>
        ),
      },
      {
        id: "requestedBy",
        label: text("columns.requestedBy"),
        sortField: "requestedBy.name",
        renderCell: (row) => row.requestedBy.name || dash,
      },
      {
        id: "createdAt",
        label: text("columns.createdAt"),
        sortField: "createdAt",
        renderCell: (row) => (row.createdAt ? formatAuditDateTime(row.createdAt) : dash),
      },
      {
        id: "reviewedBy",
        label: text("columns.reviewedBy"),
        sortField: "reviewedBy.name",
        defaultVisible: false,
        renderCell: (row) => row.reviewedBy?.name || dash,
      },
      {
        id: "reviewedAt",
        label: text("columns.reviewedAt"),
        sortField: "reviewedAt",
        defaultVisible: false,
        renderCell: (row) => (row.reviewedAt ? formatAuditDateTime(row.reviewedAt) : dash),
      },
    ],
    [dash, t],
  );
  const columnLayout = useColumnVisibility("change-requests-directory-v2", columns);

  const actionOptions = useMemo(
    () =>
      [
        {
          value: "UPDATE",
          label: text("update"),
          disabled: !canRequestChange(context, resource, id, "UPDATE"),
        },
        {
          value: "VOID",
          label: resource === "journal" ? t("accounting.journalLifecycle.reverse") : text("void"),
          disabled: !canRequestChange(context, resource, id, "VOID"),
        },
      ].filter((option) => resource !== "journal" || option.value === "VOID"),
    [context, resource, id, t],
  );

  function canCancelRow(row: ChangeRequest) {
    return row.status === "PENDING" && isOwnRequest(row, currentUid);
  }

  function canReviewRow(row: ChangeRequest) {
    return row.status === "PENDING" && canReview && (editsDirectly || !isOwnRequest(row, currentUid));
  }

  function openDetail(row: ChangeRequest) {
    setReviewing(row);
    setCloseoutRetry(null);
    reviewForm.reset({ reason: "" });
    review.reset();
  }

  async function cancelRows(rows: ChangeRequest[]) {
    if (cancellingPending.current || cancel.isPending) return;
    const targets = rows.filter(canCancelRow);
    if (!targets.length) return;
    cancellingPending.current = true;
    try {
      for (const row of targets) {
        await cancel.mutateAsync(row.id);
      }
      setSelectedIds((current) => current.filter((selectedId) => !targets.some((row) => row.id === selectedId)));
    } finally {
      cancellingPending.current = false;
    }
  }

  const reviewableSelection =
    selectedRows.length === 1 && selectedRows[0] && canReviewRow(selectedRows[0])
      ? selectedRows[0]
      : null;
  const cancellableSelection =
    selectedRows.length > 0 && selectedRows.every(canCancelRow) ? selectedRows : [];

  async function save(values: ChangeRequestFormValues) {
    if (!context || !canSubmit || submitting.current || submit.isPending) return;
    submitting.current = true;
    try {
      // Preserve the whole command, including the source version, after an ambiguous failure.
      pendingCommand.current ??= buildChangeCommand(values, context, requestId, customerProposal ?? undefined);
      await submit.mutateAsync(pendingCommand.current);
      pendingCommand.current = null;
      form.reset({
        resourceType: initialResource,
        resourceId: initialID,
        action: initialResource === "journal" ? "VOID" : initialAction,
        reason: "",
        text: "",
      });
      setLookup(null);
      setCustomerProposal(null);
      setSubmitNotice(true);
      setRequestId(createRandomId());
    } catch {
      // The mutation error is rendered below; keep the user's input and exact retry command.
    } finally {
      submitting.current = false;
    }
  }

  async function reviewRequest(approve: boolean, values: { reason: string }) {
    if (!reviewing || reviewing.status !== "PENDING" || !canReview || reviewingPending.current || review.isPending) return;
    if (approve && journalUpdateReview) return;
    if (!approve && !values.reason) {
      reviewForm.setError("reason", { message: text("reviewReason") });
      return;
    }
    reviewingPending.current = true;
    try {
      await review.mutateAsync({
        id: reviewing.id,
        resourceType: reviewing.resourceType,
        approve,
        reason: values.reason,
      });
      setCloseoutRetry(null);
      setReviewing(null);
    } catch (error) {
      // Invoice voids and journal reversals post through today's closeout — open it, then retry approve.
      if (approve && isCloseoutRequired(error)) {
        review.reset();
        setCloseoutRetry({ reason: values.reason });
        return;
      }
      // Keep the review open and display the API failure without losing its reason.
    } finally {
      reviewingPending.current = false;
    }
  }

  if (!canAccessChangeRequests(hasPermission)) {
    return <p>{t("common.errors.forbidden")}</p>;
  }
  const field = resource === "pickup" ? "purpose" : resource === "inventory" || resource === "customer" ? "notes" : resource === "invoice" ? "receiverName" : "descriptionField";

  return <div className="space-y-6">
    <PageHeader title={text("title")} description={text("description")} />
    {!editsDirectly ? <p className="rounded-md border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm text-destructive" role="status">{text("approvalNotice")}</p> : null}
    {submitNotice ? (
      <p role="status" className="rounded-md border border-emerald-600/30 bg-emerald-600/5 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-200">
        {text("submitted")}
      </p>
    ) : null}
    {showCompose ? <Card><CardContent className="pt-6">
      <form onSubmit={event => { void form.handleSubmit(save)(event); }} onChange={() => {
        if (!submit.isPending && !submitting.current) {
          pendingCommand.current = null;
          setRequestId(createRandomId());
          submit.reset();
        }
      }} className="space-y-4" aria-labelledby="change-request-compose-heading">
        <div className="space-y-1">
          <h2 id="change-request-compose-heading" className="text-base font-medium">
            {text("composeTitle")}
          </h2>
          <ChangeRequestRecordHeading row={composeHeadingRow} typeLabel={text(resource)} />
        </div>
        {lookupMatches && target.isFetching ? (
          <p role="status" className="text-sm text-muted-foreground">{text("verifying")}</p>
        ) : null}
        {target.isError && lookupMatches ? <p role="alert">{normalizeApiError(target.error).message}</p> : null}
        {context ? <>
          <p className="text-sm text-muted-foreground">{text("verified")}</p>
          <div className="space-y-2">
            <Label htmlFor="change-action">{text("action")}</Label>
            <SearchableSelect
              id="change-action"
              options={actionOptions.map((option) => ({
                value: option.value,
                label: option.label,
                disabled: option.disabled,
              }))}
              value={action}
              onValueChange={(value) => {
                if (value === "UPDATE" || value === "VOID") {
                  form.setValue("action", value, { shouldDirty: true, shouldValidate: true });
                }
              }}
              placeholder={text("action")}
              searchPlaceholder={t("common.ui.selectPlaceholder")}
              disabled={submit.isPending}
              searchable={false}
            />
          </div>
          {action === "UPDATE" ? <>
            {resource === "customer" ? (
              <div className="space-y-2">
                <Label>{text("customer")}</Label>
                <Button type="button" variant="outline" disabled={customerQuery.isLoading || !customerQuery.data || submit.isPending} onClick={() => setCustomerEditorOpen(true)}>
                  {customerProposal ? text("update") : text("edit")}
                </Button>
                {customerProposal ? <p className="text-sm text-muted-foreground" role="status">{text("verified")}</p> : null}
              </div>
            ) : (
              <div className="space-y-2"><Label htmlFor="change-text">{text(field)}</Label>
                <Input id="change-text" autoComplete="off" {...form.register("text")} disabled={submit.isPending} />
              </div>
            )}
          </> : null}
          <div className="space-y-2"><Label htmlFor="change-reason">{text("reason")}</Label>
            <textarea id="change-reason" className="min-h-24 w-full rounded-md border bg-background p-3" {...form.register("reason")} disabled={submit.isPending} />
          </div>
          {Object.keys(form.formState.errors).length ? <p role="alert">{text("invalid")}</p> : null}
          {!canSubmit ? <p role="status">{text("notAllowed")}</p> : null}
          <Button type="submit" disabled={submit.isPending || !canSubmit}>{text("submit")}</Button>
        </> : null}
        {submit.isError ? <p role="alert">{normalizeApiError(submit.error).message}</p> : null}
      </form>
    </CardContent></Card> : null}
    {canAccessChangeRequests(hasPermission) ? (
      <Card className="gap-0">
        <CardHeader className="gap-3 border-b py-4 pb-3">
          <CatalogTableToolbar
            state={list}
            presetScope="change-requests"
            searchPlaceholder={text("searchPlaceholder")}
            columnLayout={columnLayout}
          />
        </CardHeader>
        <TableSelectionToolbar
          selectedIds={selectedIds}
          pageRowIds={pageRowIds}
          totalCount={list.total}
          onSelectedIdsChange={setSelectedIds}
          actions={
            <>
              {reviewableSelection ? (
                <Button type="button" variant="outline" onClick={() => openDetail(reviewableSelection)}>
                  {text("review")}
                </Button>
              ) : null}
              {cancellableSelection.length > 0 ? (
                <Button
                  type="button"
                  variant="outline"
                  disabled={cancel.isPending}
                  onClick={() => void cancelRows(cancellableSelection)}
                >
                  {text("cancel")}
                </Button>
              ) : null}
            </>
          }
        />
        <CatalogDataTable
          state={list}
          columns={columnLayout.columns}
          columnLayout={columnLayout}
          rowKey={(row) => row.id}
          rowLabel={(row) => `${text(row.resourceType)} ${row.resourceId}`}
          emptyMessage={text("empty")}
          retryLabel={text("retry")}
          onRowClick={openDetail}
          activeRowId={reviewing?.id}
        />
        <CatalogTablePagination state={list} />
      </Card>
    ) : null}
    <Dialog
      open={Boolean(reviewing)}
      onOpenChange={(open) => {
        if (!open && !review.isPending && !closeoutRetry) {
          setReviewing(null);
        }
      }}
    >
      <CompactActionDialogContent>
        <CompactActionDialogHeader
          icon={FilePenLine}
          title={text("review")}
          description={text("reviewDescription")}
        />
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (!reviewing || !canReviewRow(reviewing)) return;
            void reviewForm.handleSubmit((values) => reviewRequest(true, values))(event);
          }}
          className="flex min-h-0 flex-1 flex-col"
        >
          <CompactActionDialogBody className="space-y-3">
            {reviewingDetail ? (
              <ChangeRequestRecordHeading
                row={reviewingDetail}
                typeLabel={text(reviewingDetail.resourceType)}
              />
            ) : null}
            {reviewingDetail ? (
              <p className="text-sm">
                <StatusBadge
                  status={reviewingDetail.status}
                  label={text(reviewingDetail.status.toLowerCase())}
                />
                <span className="ml-2 text-muted-foreground">
                  {text(changeRequestActionKey(reviewingDetail))}
                  {reviewingDetail.createdAt
                    ? ` · ${formatAuditDateTime(reviewingDetail.createdAt)}`
                    : null}
                </span>
              </p>
            ) : null}
            {reviewingDetail?.reason ? (
              <div className="space-y-1">
                <p className="text-sm font-medium">{text("reason")}</p>
                <p className="text-sm text-muted-foreground">{reviewingDetail.reason}</p>
              </div>
            ) : null}
            {reviewingDetail ? (
              <ChangeRequestChangesPanel
                row={reviewingDetail}
                isLoadingDetail={reviewDetail.isFetching && !reviewDetail.data}
              />
            ) : null}
            {reviewingDetail?.reviewReason ? (
              <div className="space-y-1">
                <p className="text-sm font-medium">{text("reviewReason")}</p>
                <p className="text-sm text-muted-foreground">{reviewingDetail.reviewReason}</p>
              </div>
            ) : null}
            {reviewing && canReviewRow(reviewing) ? (
              <div className="space-y-2">
                <Label htmlFor="review-reason">{text("reviewReason")}</Label>
                <textarea
                  id="review-reason"
                  className="min-h-24 w-full rounded-md border bg-background p-3"
                  {...reviewForm.register("reason")}
                  disabled={review.isPending}
                />
                {reviewForm.formState.errors.reason ? <p role="alert">{text("invalid")}</p> : null}
                {journalUpdateReview ? <p role="status" className="text-sm text-muted-foreground">{t("accounting.dailyIncome.immutableDescription")}</p> : null}
                {closeoutRetry ? (
                  <p role="status" className="text-sm text-amber-700 dark:text-amber-300">
                    {text("closeoutRequired")}
                  </p>
                ) : null}
                {review.isError ? (
                  <p role="alert">{normalizeApiError(review.error).message}</p>
                ) : null}
              </div>
            ) : null}
          </CompactActionDialogBody>
          {reviewing && canReviewRow(reviewing) ? (
            <CompactActionDialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={review.isPending || !reviewReason.trim()}
                onClick={() => {
                  void reviewForm.handleSubmit((values) => reviewRequest(false, values))();
                }}
              >
                {text("reject")}
              </Button>
              {journalUpdateReview ? null : (
                <Button type="submit" disabled={review.isPending}>
                  {text("approve")}
                </Button>
              )}
            </CompactActionDialogFooter>
          ) : (
            <CompactActionDialogFooter
              onCancel={() => setReviewing(null)}
              cancelLabel={t("common.actions.close")}
            />
          )}
        </form>
      </CompactActionDialogContent>
    </Dialog>
    {closeoutRetry ? (
      <CloseoutRolloverDialog
        open
        onOpenChange={(open) => {
          if (!open) setCloseoutRetry(null);
        }}
        onReady={async () => {
          const pending = closeoutRetry;
          setCloseoutRetry(null);
          if (pending) {
            await reviewRequest(true, { reason: pending.reason });
          }
        }}
      />
    ) : null}
    <Dialog open={customerEditorOpen} onOpenChange={setCustomerEditorOpen}>
      <DialogContent className="flex max-h-[90dvh] max-w-4xl flex-col overflow-hidden p-0">
        <DialogHeader className="px-6 pt-6">
          <DialogTitle>{text("customer")}</DialogTitle>
        </DialogHeader>
        {customerQuery.data ? (
          <CustomerForm
            initialValues={customerToFormValues(customerQuery.data)}
            isEditing
            submitLabel={text("update")}
            onCancel={() => setCustomerEditorOpen(false)}
            onSubmit={async (values: CustomerFormValues) => {
              setCustomerProposal(await buildCustomerChangePayload(values));
              pendingCommand.current = null;
              setRequestId(createRandomId());
              setCustomerEditorOpen(false);
            }}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  </div>;
}

function changeRequestActionKey(row: ChangeRequest) {
  return row.resourceType === "journal" && row.action === "VOID" ? "journalCancellation" : row.action.toLowerCase();
}

function isOwnRequest(row: ChangeRequest, uid: string) {
  return Boolean(uid) && row.requesterUID === uid;
}

function StatusBadge({ status, label }: { status: ChangeRequest["status"]; label: string }) {
  return (
    <Badge
      variant={status === "CANCELLED" ? "outline" : "default"}
      className={cn(
        status === "PENDING" && "bg-destructive text-destructive-foreground hover:bg-destructive/90",
        status === "APPROVED" && "bg-emerald-600 text-white hover:bg-emerald-600/90",
        status === "REJECTED" && "bg-muted text-muted-foreground hover:bg-muted",
      )}
    >
      {label}
    </Badge>
  );
}
