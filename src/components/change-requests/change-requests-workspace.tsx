"use client";

import { useSearchParams } from "next/navigation";
import { useRef, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useAuth } from "@/lib/auth/hooks/use-auth";
import { useTranslation } from "@/lib/i18n";
import { normalizeApiError } from "@/lib/api/axios";
import { createRandomId } from "@/lib/utils/id";
import { useCancelChange, useChangeRequestsTable, useChangeTarget, useSubmitChange, useReviewChange } from "@/lib/change-requests/hooks";
import { CatalogTablePagination, CatalogTableToolbar } from "@/components/app-shell/catalog-table-toolbar";
import type { ChangeRequest, ChangeResource, NewChange } from "@/lib/change-requests/api";
import { CHANGE_RESOURCES, changeRequestFormSchema, changeReviewSchema, type ChangeRequestFormValues } from "@/lib/change-requests/schemas/change-request.schema";
import { canAccessChangeRequests, canApproveChange, canEditDirectly, canSubmitChangeRequest } from "@/lib/change-requests/permissions";
import { buildChangeCommand, canRequestChange } from "@/lib/change-requests/utils/commands";
import { PageHeader } from "@/components/app-shell/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import {
  CompactActionDialogBody,
  CompactActionDialogContent,
  CompactActionDialogFooter,
  CompactActionDialogHeader,
} from "@/components/forms/compact-action-dialog";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CustomerForm } from "@/components/customers/customer-form";
import { useCustomer } from "@/lib/customers/hooks/use-customers";
import { buildCustomerChangePayload } from "@/lib/customers/api/customers-api";
import { customerToFormValues, type CustomerFormValues } from "@/lib/customers/types";
import { FilePenLine } from "lucide-react";
import { cn } from "@/lib/utils";

export function ChangeRequestsWorkspace() {
  const { companyId, user, email, roleId, permissions } = useAuth();
  const grants = permissions.map(value => `${value.resourceType}:${value.name}`).sort().join("|");
  return <Workspace key={`${companyId}:${user?.uid ?? email}:${roleId}:${grants}`} />;
}

function Workspace() {
  const search = useSearchParams();
  const initialResource = CHANGE_RESOURCES.find(value => value === search.get("resourceType")) ?? "pickup";
  const initialID = search.get("resourceId") ?? "";
  const { hasPermission, user } = useAuth();
  const { t } = useTranslation();
  const text = (key: string) => t(`accounting.changeRequests.${key}`);
  const list = useChangeRequestsTable();
  const submit = useSubmitChange();
  const review = useReviewChange();
  const cancel = useCancelChange();
  const [reviewing, setReviewing] = useState<ChangeRequest | null>(null);
  const [requestId, setRequestId] = useState(createRandomId);
  const [customerEditorOpen, setCustomerEditorOpen] = useState(false);
  const [customerProposal, setCustomerProposal] = useState<Record<string, unknown> | null>(null);
  const pendingCommand = useRef<NewChange | null>(null);
  const submitting = useRef(false);
  const reviewingPending = useRef(false);
  const cancellingPending = useRef(false);
  const [lookup, setLookup] = useState<{ resourceType: ChangeResource; resourceId: string } | null>(
    initialID ? { resourceType: initialResource, resourceId: initialID } : null,
  );
  const form = useForm<ChangeRequestFormValues>({
    resolver: zodResolver(changeRequestFormSchema),
    defaultValues: { resourceType: initialResource, resourceId: initialID, action: search.get("action") === "VOID" ? "VOID" : "UPDATE", reason: "", text: "", amount: "" },
  });
  const reviewForm = useForm<{ reason: string }>({ resolver: zodResolver(changeReviewSchema), defaultValues: { reason: "" } });
  const [resource, rawId, action] = useWatch({ control: form.control, name: ["resourceType", "resourceId", "action"] });
  const id = rawId.trim();
  const reviewReason = useWatch({ control: reviewForm.control, name: "reason" });
  const lookupMatches = lookup?.resourceType === resource && lookup?.resourceId === id;
  const target = useChangeTarget(resource, id, lookupMatches);
  const context = lookupMatches && !target.isError && !target.isFetching ? target.data?.data : undefined;
  const customerQuery = useCustomer(resource === "customer" && context ? id : null, resource === "customer" && Boolean(context));
  const canCreate = canSubmitChangeRequest(hasPermission);
  const canReview = canApproveChange(hasPermission);
  const editsDirectly = canEditDirectly(hasPermission);
  const canSubmit = canCreate && canRequestChange(context, resource, id, action) &&
    (resource !== "customer" || action !== "UPDATE" || Boolean(customerProposal));
  const currentUid = user?.uid ?? "";

  async function save(values: ChangeRequestFormValues) {
    if (!context || !canSubmit || submitting.current || submit.isPending) return;
    submitting.current = true;
    try {
      // Preserve the whole command, including the source version, after an ambiguous failure.
      pendingCommand.current ??= buildChangeCommand(values, context, requestId, customerProposal ?? undefined);
      await submit.mutateAsync(pendingCommand.current);
      pendingCommand.current = null;
      form.reset();
      setLookup(null);
      setCustomerProposal(null);
      setRequestId(createRandomId());
    } catch {
      // The mutation error is rendered below; keep the user's input and exact retry command.
    } finally {
      submitting.current = false;
    }
  }

  async function reviewRequest(approve: boolean, values: { reason: string }) {
    if (!reviewing || reviewing.status !== "PENDING" || !canReview || reviewingPending.current || review.isPending) return;
    if (!approve && !values.reason) {
      reviewForm.setError("reason", { message: text("reviewReason") });
      return;
    }
    reviewingPending.current = true;
    try {
      await review.mutateAsync({ id: reviewing.id, resourceType: reviewing.resourceType, approve, reason: values.reason });
      setReviewing(null);
    } catch {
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
    {canCreate ? <Card><CardContent className="pt-6">
      <form onSubmit={event => { void form.handleSubmit(save)(event); }} onChange={() => {
        if (!submit.isPending && !submitting.current) {
          pendingCommand.current = null;
          setRequestId(createRandomId());
          submit.reset();
        }
      }} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2"><Label htmlFor="change-resource">{text("resource")}</Label>
            <select id="change-resource" className="h-10 w-full rounded-md border bg-background px-3" {...form.register("resourceType")} disabled={submit.isPending}>
              {CHANGE_RESOURCES.map(value => <option key={value} value={value}>{text(value)}</option>)}
            </select>
          </div>
          <div className="space-y-2"><Label htmlFor="change-id">{text("record")}</Label>
            <Input id="change-id" {...form.register("resourceId")} disabled={submit.isPending} />
          </div>
        </div>
        <Button type="button" variant="outline" disabled={!id || target.isFetching || submit.isPending} onClick={() => {
          if (lookupMatches) void target.refetch();
          else setLookup({ resourceType: resource, resourceId: id });
        }}>{text("verify")}</Button>
        {target.isError && lookupMatches ? <p role="alert">{normalizeApiError(target.error).message}</p> : null}
        {context ? <>
          <p className="text-sm text-muted-foreground">{text("verified")}</p>
          <div className="space-y-2"><Label htmlFor="change-action">{text("action")}</Label>
            <select id="change-action" className="h-10 w-full rounded-md border bg-background px-3" {...form.register("action")} disabled={submit.isPending}>
              <option value="UPDATE" disabled={!canRequestChange(context, resource, id, "UPDATE")}>{text("update")}</option>
              <option value="VOID" disabled={!canRequestChange(context, resource, id, "VOID")}>{text("void")}</option>
            </select>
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
                <Input id="change-text" {...form.register("text")} disabled={submit.isPending} />
              </div>
            )}
            {resource === "journal" ? <div className="space-y-2"><Label htmlFor="change-amount">{text("amount")}</Label>
              <Input id="change-amount" type="number" min="0.01" step="0.01" {...form.register("amount")} disabled={submit.isPending} />
            </div> : null}
          </> : null}
          <div className="space-y-2"><Label htmlFor="change-reason">{text("reason")}</Label>
            <textarea id="change-reason" className="min-h-24 w-full rounded-md border bg-background p-3" {...form.register("reason")} disabled={submit.isPending} />
          </div>
          {Object.keys(form.formState.errors).length ? <p role="alert">{text("invalid")}</p> : null}
          {!canSubmit ? <p role="status">{text("notAllowed")}</p> : null}
          <Button type="submit" disabled={submit.isPending || !canSubmit}>{text("submit")}</Button>
        </> : null}
        {submit.isError ? <p role="alert">{normalizeApiError(submit.error).message}</p> : null}
        {submit.isSuccess ? <p role="status">{text("submitted")}</p> : null}
      </form>
    </CardContent></Card> : null}
    {canAccessChangeRequests(hasPermission) ? <Card className="gap-0">
      <CardHeader className="gap-3 border-b py-4 pb-3">
        <CatalogTableToolbar state={list} presetScope="change-requests" searchPlaceholder={text("searchPlaceholder")} />
      </CardHeader>
      {list.isLoading ? <p role="status" className="px-6 py-12 text-sm text-muted-foreground">{text("loading")}</p> : null}
      {list.isError ? <p role="alert" className="border-b px-6 py-3 text-sm text-destructive">{normalizeApiError(list.error).message}</p> : null}
      {!list.isLoading && !list.isError && !list.items.length ? <p className="px-6 py-12 text-sm text-muted-foreground">{list.hasActiveFilters ? t("common.table.noMatches") : text("empty")}</p> : null}
      {!list.isLoading && !list.isError && list.items.length ? <div className="space-y-3 p-6">{list.items.map(row => {
        const own = isOwnRequest(row, currentUid);
        const canCancelRow = row.status === "PENDING" && own;
        const canReviewRow = row.status === "PENDING" && canReview && (editsDirectly || !own);
        return <Card key={row.id}>
      <CardContent className="space-y-3 pt-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-medium">{text(row.resourceType)} · {row.resourceId}</p>
          <StatusBadge status={row.status} label={text(row.status.toLowerCase())} />
        </div>
        <p className="text-sm text-muted-foreground">{new Date(row.createdAt).toLocaleString()}</p>
        <p>{text(row.action.toLowerCase())}: {row.reason}</p>
        <p className="text-sm text-muted-foreground">{text("supervisor")}: {row.requestedBy.name}</p>
        {row.items?.length ? <dl className="space-y-1 text-sm">{row.items.map(item => <div key={item.field}>
          <dt className="font-medium">{text(item.field === "receiver" ? "receiverName" : item.field === "description" ? "descriptionField" : item.field)}</dt>
          <dd>{text("before")}: {changeValue(item.previousValue)} → {text("after")}: {changeValue(item.newValue)}</dd>
        </div>)}</dl> : row.proposedChanges ? <dl className="space-y-1 text-sm">{Object.entries(row.proposedChanges).map(([key, value]) => <div key={key}>
          <dt className="font-medium">{text(key === "receiver" ? "receiverName" : key === "description" ? "descriptionField" : key)}</dt>
          <dd>{row.originalValues && key in row.originalValues ? <span>{text("before")}: {changeValue(row.originalValues[key])} → </span> : null}{text("after")}: {changeValue(value)}</dd>
        </div>)}</dl> : null}
        {row.reviewReason ? <p>{row.reviewReason}</p> : null}
        {row.reviewedBy ? <p className="text-sm text-muted-foreground">{row.reviewedBy.name}{row.reviewedAt ? ` · ${new Date(row.reviewedAt).toLocaleString()}` : ""}</p> : null}
        <div className="flex flex-wrap gap-2">
          {canReviewRow ? <Button variant="outline" onClick={() => {
            setReviewing(row);
            reviewForm.reset({ reason: "" });
            review.reset();
          }}>{text("review")}</Button> : null}
          {canCancelRow ? <Button variant="outline" disabled={cancel.isPending} onClick={() => {
            if (cancellingPending.current || cancel.isPending) return;
            cancellingPending.current = true;
            void cancel.mutateAsync(row.id).finally(() => { cancellingPending.current = false; });
          }}>{text("cancel")}</Button> : null}
        </div>
      </CardContent>
    </Card>;
      })}</div> : null}
      <CatalogTablePagination state={list} />
    </Card> : null}
    <Dialog open={Boolean(reviewing)} onOpenChange={open => { if (!open && !review.isPending) setReviewing(null); }}>
      <CompactActionDialogContent>
        <CompactActionDialogHeader
          icon={FilePenLine}
          title={text("review")}
          description={text("reviewDescription")}
        />
        <form
          onSubmit={event => { void reviewForm.handleSubmit(values => reviewRequest(true, values))(event); }}
          className="flex min-h-0 flex-1 flex-col"
        >
          <CompactActionDialogBody>
            {reviewing?.reason ? <p>{reviewing.reason}</p> : null}
            <div className="space-y-2">
              <Label htmlFor="review-reason">{text("reviewReason")}</Label>
              <textarea id="review-reason" className="min-h-24 w-full rounded-md border bg-background p-3" {...reviewForm.register("reason")} disabled={review.isPending} />
              {reviewForm.formState.errors.reason ? <p role="alert">{text("invalid")}</p> : null}
              {review.isError ? <p role="alert">{normalizeApiError(review.error).message}</p> : null}
            </div>
          </CompactActionDialogBody>
          <CompactActionDialogFooter>
            <Button type="button" variant="outline" disabled={review.isPending || !reviewReason.trim()} onClick={() => { void reviewForm.handleSubmit(values => reviewRequest(false, values))(); }}>{text("reject")}</Button>
            <Button type="submit" disabled={review.isPending}>{text("approve")}</Button>
          </CompactActionDialogFooter>
        </form>
      </CompactActionDialogContent>
    </Dialog>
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

function changeValue(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "object" && "name" in value) return String((value as { name: unknown }).name);
  if (Array.isArray(value)) return value.map(changeValue).join(", ");
  if (typeof value === "object") return Object.entries(value).map(([key, item]) => `${key}: ${changeValue(item)}`).join(", ");
  return String(value);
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
