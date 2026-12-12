import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("../../scripts/simulate-accounting-journals.mjs", import.meta.url));

function mockClearanceApi({ currency, rate, before, after, replay = after, closeoutStatus = "CLOSED" }) {
  let requests = 0;
  let command;
  const receipt = {
    id: "receipt",
    description: "MOCK ACCT 123 priority closed-period receipt",
    transactionType: "PAYMENT",
    transactionAmount: 0.01,
    invoice: { id: "invoice" },
    incomeStatement: { id: 2 },
    paymentMethod: { name: "ZELLE" },
  };

  globalThis.fetch = async (raw, options) => {
    const { pathname } = new URL(raw);
    const cleared = requests > 0;
    let data;
    switch (`${options.method} ${pathname}`) {
      case "GET /v1/users/current":
        data = { id: 1, branch: { id: 1 } };
        break;
      case "GET /v1/journals/receipt":
        data = { ...receipt, clearanceStatus: cleared ? "CLEARED" : "OUTSTANDING" };
        break;
      case "GET /v1/income-statements/2":
        data = { id: 2, status: closeoutStatus, branch: { id: 1 } };
        break;
      case "GET /v1/income-statements/2/summary-total":
        data = {
          currency,
          rate,
          totals: [{ header: "BOOKED", value: 125, order: 1 }],
          bankSettlement: [before, after, replay][requests],
        };
        break;
      case "GET /v1/invoices/invoice":
        data = { id: "invoice", number: "MOCK-CLOSEOUT-123", balance: cleared ? 9.99 : 10, payment: cleared ? 0.01 : 0 };
        break;
      case "POST /v1/journals/search":
        data = cleared ? [] : [receipt];
        break;
      case "POST /v1/journals/clear":
        if (closeoutStatus === "OPEN" || (requests && options.body !== command)) {
          return new Response(JSON.stringify({ message: "Unexpected clearance or replay" }), { status: 409 });
        }
        command = options.body;
        requests += 1;
        data = {};
        break;
      default:
        return new Response(JSON.stringify({ message: "Unexpected request" }), { status: 404 });
    }
    return Response.json({ success: true, data });
  };
}

function runClearance(options) {
  const fixtureSource = `(${mockClearanceApi})(${JSON.stringify(options)})`;
  const result = spawnSync(process.execPath, [
    "--import",
    `data:text/javascript,${encodeURIComponent(fixtureSource)}`,
    script,
    "--closed-receipt",
    "receipt",
    "--keep",
  ], {
    encoding: "utf8",
    env: {
      ...process.env,
      EMSYS_API_BASE_URL: "http://127.0.0.1:19000/v1",
      EMSYS_COMPANY_ID: "fixture",
      EMSYS_TOKEN: "fixture",
      EMSYS_SKIP_CRUD: "0",
    },
  });
  assert.ifError(result.error);
  return { status: result.status, output: result.stdout + result.stderr };
}

const converted = {
  currency: "DOP",
  rate: 1.5,
  before: { pendingCents: 3, clearedCents: 0 },
  after: { pendingCents: 2, clearedCents: 2 },
};

test("closed-period clearance accepts independently rounded settlement buckets", () => {
  const result = runClearance(converted);
  assert.equal(result.status, 0, result.output);
  assert.match(result.output, /replay readback.*pendingCents=2 clearedCents=2/);
});

test("closed-period clearance rejects a mismatch outside the conversion rounding range", () => {
  const result = runClearance({ ...converted, after: { pendingCents: 2, clearedCents: 4 } });
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /clear readback.*consistent with the receipt/);
});

test("clearance replay must leave both buckets identical even inside the conversion rounding range", () => {
  const result = runClearance({ ...converted, replay: { pendingCents: 1, clearedCents: 2 } });
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, /replay readback.*same settlement totals/);
});

test("USD clearance requires exact cents and rejects an open period before writing", () => {
  const usd = { currency: "USD", rate: 1, before: { pendingCents: 3, clearedCents: 0 } };
  const success = runClearance({ ...usd, after: { pendingCents: 2, clearedCents: 1 } });
  assert.equal(success.status, 0, success.output);
  const incorrect = runClearance({ ...usd, after: { pendingCents: 1, clearedCents: 1 } });
  assert.equal(incorrect.status, 1, incorrect.output);
  const open = runClearance({ ...converted, closeoutStatus: "OPEN" });
  assert.equal(open.status, 1, open.output);
  assert.match(open.output, /outstanding bank payment from a closed period/);
  assert.doesNotMatch(open.output, /after closeout: clear/);
});
