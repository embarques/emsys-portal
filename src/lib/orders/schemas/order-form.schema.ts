import { z } from "zod";

import {
  hasDuplicateOrderCommentItems,
  isOrderCommentComplete,
  isOrderPartyAddressChosen,
  type OrderFormValues,
} from "@/lib/orders/types";
import { getCompleteAppointmentReceivers } from "@/lib/orders/utils/appointment-form-steps";

/**
 * Zod schema for OrderFormValues.
 *
 * Validation keys match those produced by getAppointmentDetailsError /
 * getAppointmentReceiversError — displayed via t(key) at the form level.
 * The unverified-address check is runtime-conditional (googleMapsConfigured)
 * so it is handled only in the form component, not here.
 */
export const orderFormSchema = z.custom<OrderFormValues>().superRefine((values, context) => {
  // Sender
  if (!values.sender) {
    context.addIssue({ code: "custom", path: ["senderId"], message: "orders.form.validation.senderRequired" });
  } else if (!isOrderPartyAddressChosen(values.sender, values.senderAddressIndex)) {
    context.addIssue({ code: "custom", path: ["senderAddressIndex"], message: "orders.form.validation.senderAddressRequired" });
  }

  // Date
  if (!values.date?.trim() || Number.isNaN(new Date(values.date).getTime())) {
    context.addIssue({ code: "custom", path: ["date"], message: "orders.form.validation.pickupDateRequired" });
  }

  // Comments
  if (!values.comments?.some(isOrderCommentComplete)) {
    context.addIssue({ code: "custom", path: ["comments"], message: "orders.form.validation.commentRequired" });
  } else if (hasDuplicateOrderCommentItems(values.comments)) {
    context.addIssue({ code: "custom", path: ["comments"], message: "orders.form.validation.duplicateCommentItem" });
  }

  // Receivers — duplicates among complete rows only
  const complete = getCompleteAppointmentReceivers(values.receivers ?? []);
  if (new Set(complete.map((row) => row.customer?.id)).size !== complete.length) {
    context.addIssue({ code: "custom", path: ["receivers"], message: "orders.form.validation.duplicateReceiver" });
  }
});
