# Acceptance Test: Top-level service declarations (#681)

## Summary

Verify that `service` can be declared at the top level of a `.krs` file
(outside any `system` block), that a warning is emitted for unassigned
services, and that they appear in the system view SVG alongside top-level
domains and system children. Also verifies the zero-system case where the
file contains only unassigned services / domains.

Mirrors AT-0040 (top-level domain).

---

## Prerequisites

- App is running

---

## Test Cases

### TC-1: Top-level service renders alongside system children

> ✅ Automated — `packages/e2e/tests/at-0057-top-level-service.spec.ts` › `top-level services render and emit unassigned warnings (TC-1, TC-2)`

1. Enter the following in the editor:
   ```krs
   service AuthStandalone { label "認証" }
   domain Payment { label "決済" }

   system ECPlatform {
     service ECommerce {
       label "ECサイト"
     }
   }
   ```
2. Verify the SVG preview renders **two labeled frames side by side**:
   - `ECPlatform` frame containing `ECommerce`
   - `Unassigned` frame containing `AuthStandalone` and `Payment`

**Expected**: Orphan service and domain live in a shared `Unassigned` frame, clearly separated from `ECPlatform` so the viewer sees they are not members of that system.

### TC-2: Unassigned service warning displayed

> ✅ Automated — `packages/e2e/tests/at-0057-top-level-service.spec.ts` › `top-level services render and emit unassigned warnings (TC-1, TC-2)`

1. Use the same `.krs` input as TC-1
2. Check the diagnostics panel (press its header if the list is closed)

**Expected**: Warning is shown:
- `service "認証" is not assigned to any system`

(AT-0040's unassigned-domain warning for `決済` continues to fire independently.)

### TC-3: Zero-system file renders orphans only

> ✅ Automated — `packages/e2e/tests/at-0057-top-level-service.spec.ts` › `zero-system file renders orphan service drill-down (TC-3)`

1. Enter the following in the editor (no `system` block):
   ```krs
   service ECommerce {
     domain Orders {
       usecase ManageOrders { label "注文管理" }
     }
   }
   ```
2. Verify the preview is not the "No diagram" placeholder and renders a single `Unassigned` frame containing `ECommerce`
3. Click the `ECommerce` node to drill down

**Expected**:
- Root view shows the `ECommerce` service node inside the `Unassigned` frame
- Drill-down into `ECommerce` shows the `Orders` domain (a usecase directly under a service is rejected from `.krs language v2.0`, #2924)

### TC-4: Services nested in a system do not emit unassigned-service warning

> ✅ Automated — `packages/e2e/tests/at-0057-top-level-service.spec.ts` › `services nested inside a system do not emit unassigned warnings (TC-4)`

1. Enter the following in the editor:
   ```krs
   system ECPlatform {
     service ECommerce { label "ECサイト" }
   }
   ```
2. Check the diagnostics panel (no panel means no findings; press its header if the list is closed)

**Expected**: No `not assigned to any system` warning is shown.
