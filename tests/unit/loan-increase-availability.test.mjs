import assert from "node:assert/strict";
import test from "node:test";

import { isLoanIncreaseEnabled } from "../../src/lib/accounting/loans/loan-increase.ts";

test("loan increase is available by default and supports an explicit kill switch", () => {
  const previous = process.env.NEXT_PUBLIC_LOAN_INCREASE_ENABLED;
  try {
    delete process.env.NEXT_PUBLIC_LOAN_INCREASE_ENABLED;
    assert.equal(isLoanIncreaseEnabled(), true);

    process.env.NEXT_PUBLIC_LOAN_INCREASE_ENABLED = "true";
    assert.equal(isLoanIncreaseEnabled(), true);

    process.env.NEXT_PUBLIC_LOAN_INCREASE_ENABLED = "false";
    assert.equal(isLoanIncreaseEnabled(), false);
  } finally {
    if (previous === undefined) delete process.env.NEXT_PUBLIC_LOAN_INCREASE_ENABLED;
    else process.env.NEXT_PUBLIC_LOAN_INCREASE_ENABLED = previous;
  }
});
