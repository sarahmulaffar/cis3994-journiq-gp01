# Journiq - completed parts for Modules 1-4

## Run these SQL files in Supabase (SQL Editor), in this order, if not already run
1. `supabase/migrations/20261201_expense_function_fix.sql`  (fixes "Could not find the function public.create_expense_with_splits")
2. `supabase/migrations/20261201_admin_user_management.sql` (admin suspend / deactivate users)

`supabase/RUN_ALL_IN_ORDER.sql` already contains both at the end.
The expense error is also handled in code now: if the function is missing, the backend saves the expense directly, so logging an expense works either way.

## Module 1 - User Management (incl. Admin Dashboard)
- Forgot password / reset password (email link) - new pages `/forgot-password`, `/reset-password`
  - In Supabase: Authentication -> URL Configuration -> add `http://localhost:5173/reset-password` to Redirect URLs.
- Change password (Profile page -> Account settings)
- Trip history on the Profile page
- Suspended / deactivated accounts are blocked at login and on every request
- Admin: manage users (search, suspend, deactivate, reactivate) and platform analytics (users, trips, tasks, spend, 14-day sign-ups)

## Module 2 - Trip Management
- Place search and trip location now work without a Google key (OpenStreetMap search); map areas show an OpenStreetMap preview when no key is set
- Admin: trip-level activity logs (`GET /api/trips/:id/activity?entity=`)

## Module 3 - Task Management
- Calendar sync is real now: downloadable `.ics` file (Google / Apple / Outlook) plus "Add to Google Calendar" links for trip dates, task deadlines and timed stops
- Admin: task audit logs section

## Module 4 - Expenses & Settlement
- Log expense no longer fails when the SQL function is missing
- Admin: expense summaries per trip and per category

## Tests
`cd backend && node --test tests/ics.test.js tests/settlement.test.js tests/tripValidation.extended.test.js test/tripValidation.test.js`
