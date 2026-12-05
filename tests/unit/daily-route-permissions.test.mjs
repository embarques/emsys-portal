import assert from "node:assert/strict";
import test from "node:test";

import {
  PERMISSIONS,
  permissionIsGranted,
  permissionKey,
} from "../../src/lib/auth/permissions.ts";

const scopedOperatorKeys = new Set([
  permissionKey(PERMISSIONS.dailyRouteOperate),
]);

test("route-scoped supervisors can update assigned appointments with the exact grant", () => {
  const grantedKeys = new Set([
    ...scopedOperatorKeys,
    permissionKey(PERMISSIONS.routeAppointmentsUpdate),
  ]);

  assert.equal(
    permissionIsGranted(PERMISSIONS.routeAppointmentsUpdate, grantedKeys),
    true,
  );
});

test("route-scoped operators without the assigned update grant remain denied", () => {
  assert.equal(
    permissionIsGranted(PERMISSIONS.routeAppointmentsUpdate, scopedOperatorKeys),
    false,
  );
});

test("assigned appointment updates do not widen other scoped mutations", () => {
  const grantedKeys = new Set([
    ...scopedOperatorKeys,
    permissionKey(PERMISSIONS.routeAppointmentsUpdate),
    permissionKey(PERMISSIONS.invoicesUpdate),
    permissionKey(PERMISSIONS.journalsUpdate),
  ]);

  assert.equal(permissionIsGranted(PERMISSIONS.invoicesUpdate, grantedKeys), false);
  assert.equal(permissionIsGranted(PERMISSIONS.journalsUpdate, grantedKeys), false);
});
