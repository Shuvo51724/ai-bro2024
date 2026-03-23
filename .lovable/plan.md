
Plan to fix `/admin` access

What I found
- Your account already exists and already has the `admin` role in the backend.
- The main problem is likely frontend auth timing, not missing permissions.
- In `AuthContext`, `isLoading` is turned off before the profile + `has_role('admin')` check finishes.
- Because of that race, opening `/admin` directly can briefly see `isAdmin = false` and redirect away before the admin check completes.
- I also saw the recent session was on `/register`, and signup failed with “User already registered”, so the app should guide existing users to sign in instead of retrying registration.

What I’ll build
1. Fix the auth/admin race condition
- Update `src/contexts/AuthContext.tsx` so profile loading and admin-role loading complete before auth is marked ready.
- Remove the current early `setIsLoading(false)` behavior that causes false redirects.
- Make role fetching deterministic on refresh, direct URL entry, and normal login.

2. Add a proper admin route guard
- Protect `/admin` with a route-level check instead of relying only on `Admin.tsx`.
- Behavior:
  - not logged in → send to `/login` with redirect back to `/admin`
  - logged in but role still loading → show loader
  - logged in, not admin → show clear access-denied handling
  - logged in, admin → open dashboard normally

3. Preserve redirect after login
- Update login flow so if someone opens `/admin` first, signs in, they return to `/admin` automatically.
- This makes the admin URL work like a normal protected page.

4. Improve admin visibility in the main UI
- Keep the admin button visible only for admins, but only after auth/role state has fully resolved.
- Prevent the current flicker/missing-button issue on initial load.

5. Improve the existing auth UX for this case
- Update register/login messaging so when signup fails with “User already registered”, the UI clearly pushes the user to sign in.
- This reduces the confusion that is currently sending you back to registration instead of admin access.

Files to update
- `src/contexts/AuthContext.tsx`
- `src/App.tsx`
- `src/pages/Admin.tsx`
- `src/pages/Login.tsx`
- `src/pages/Register.tsx`
- `src/pages/Index.tsx`

Technical details
```text
Current problem:
session found
  -> setUser(...)
  -> start fetchProfile()/has_role()
  -> setIsLoading(false) too early
  -> /admin sees isAdmin === false
  -> redirect happens
  -> admin check finishes too late

Fixed flow:
session found
  -> fetch profile + admin role
  -> set profile/isAdmin
  -> setIsLoading(false)
  -> /admin guard decides correctly
```

Notes
- No database migration is needed for this fix.
- No role change is needed; your admin role is already present.
- The goal is to make direct `/admin` access work reliably after refresh, login, and manual URL entry.
