"use client";

import type { ChangeRequest } from "@/lib/change-requests/api";
import {
  changeRequestPartyLabelFromSnapshot,
  changeRequestResourceNumber,
} from "@/lib/change-requests/utils/display";
import { formatCoreAddressLine } from "@/lib/customers/display";
import { useCustomer } from "@/lib/customers/hooks/use-customers";
import { getCustomerPrimaryCoreAddress } from "@/lib/customers/types";
import { useInvoice } from "@/lib/invoices/hooks/use-invoices";
import { getCustomerAddressLine } from "@/lib/orders/display";
import { useOrder } from "@/lib/orders/hooks/use-orders";

type Props = {
  row: ChangeRequest;
  /** When set, shown before the record title (e.g. "Invoice"). */
  typeLabel?: string;
};

export function ChangeRequestRecordHeading({ row, typeLabel }: Props) {
  const snapshot = changeRequestPartyLabelFromSnapshot(row);
  const invoiceNumber = changeRequestResourceNumber(row);

  const needsInvoiceLookup = row.resourceType === "invoice" && !invoiceNumber && !snapshot?.title;
  const needsPickupLookup =
    row.resourceType === "pickup" && (!snapshot?.title || !snapshot.subtitle);
  const needsCustomerLookup =
    row.resourceType === "customer" && (!snapshot?.title || !snapshot.subtitle);

  const invoiceQuery = useInvoice(needsInvoiceLookup ? row.resourceId : null, needsInvoiceLookup);
  const orderQuery = useOrder(needsPickupLookup ? row.resourceId : null, needsPickupLookup);
  const customerQuery = useCustomer(
    needsCustomerLookup ? row.resourceId : null,
    needsCustomerLookup,
  );

  const orderSender = orderQuery.data?.sender;
  const orderAddress = orderSender ? getCustomerAddressLine(orderSender) : null;
  const fromOrder = orderQuery.data
    ? {
        title: orderSender?.name?.trim() || null,
        subtitle: orderAddress && orderAddress !== "—" ? orderAddress : null,
      }
    : null;

  const customerAddress = customerQuery.data
    ? formatCoreAddressLine(getCustomerPrimaryCoreAddress(customerQuery.data)).trim()
    : null;
  const fromCustomer = customerQuery.data
    ? {
        title: customerQuery.data.name?.trim() || null,
        subtitle: customerAddress && customerAddress !== "—" ? customerAddress : null,
      }
    : null;

  const fromInvoice = invoiceQuery.data?.invoiceNumber?.trim()
    ? { title: invoiceQuery.data.invoiceNumber.trim(), subtitle: null as string | null }
    : invoiceNumber
      ? { title: invoiceNumber, subtitle: null as string | null }
      : null;

  const title = snapshot?.title ?? fromOrder?.title ?? fromCustomer?.title ?? fromInvoice?.title ?? null;
  const subtitle =
    snapshot?.subtitle ??
    fromOrder?.subtitle ??
    fromCustomer?.subtitle ??
    fromInvoice?.subtitle ??
    null;
  const showId = !title || title !== row.resourceId;
  const primary = title ?? (showId ? row.resourceId : null);

  return (
    <div className="min-w-0">
      <p className="font-medium">
        {typeLabel ? (
          <>
            {typeLabel}
            {primary ? <> · {primary}</> : null}
          </>
        ) : (
          (primary ?? row.resourceId)
        )}
      </p>
      {subtitle ? (
        <p className="truncate text-xs text-muted-foreground" title={subtitle}>
          {subtitle}
        </p>
      ) : null}
      {title && showId ? (
        <p className="truncate font-mono text-xs text-muted-foreground" title={row.resourceId}>
          {row.resourceId}
        </p>
      ) : null}
    </div>
  );
}
