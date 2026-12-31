# Manage leave balances (approved 2026-12-31)

**Intent:** Admins and Accounts (role `viewer`) can adjust any staff member's leave balance in the app.

**Behaviour**
- People page: "Leave balances" in each person's menu, for Admin and Accounts. Accounts get no other actions.
- Dialog lists active leave types for the current financial year: allowance (editable), used, left (live).
- Used days are never editable; they come only from approved leave.
- Accounts cannot change their own balance; admins can change anyone's.

**Constraints:** allowance is 0–999 days, at most one decimal place (accrued leave isn't always whole or half days). Rules are enforced in the database, not just the UI.

**Approaches**
1. *Picked:* `set_leave_allowances` database function, matching the company shutdown pattern. Checks role, own-balance rule and values; saves all rows or none.
2. Widen the `leave_balances` write policy to `viewer`. Less code, but lets Accounts change used days and their own balance.

**Non-goals:** other financial years, change history.

**Rollout:** re-run `supabase/setup.sql`.
