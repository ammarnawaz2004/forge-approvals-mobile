# Forge Approvals Mobile

An Expo / React Native companion for Forge Approvals. Requesters can sign in, submit purchases, and follow their status and audit history. Approvers can review the queue, approve or reject submitted requests with a note, and see who recorded each event.

The mobile workspace includes overview metrics, role-aware navigation, request search and status filters, pull-to-refresh, expandable audit timelines, confirmed approval actions, and a profile and security screen.

## Run it

1. Start Forge from `outputs/projects/05-laravel-approvals` with `docker compose up --build -d`.
2. In this folder, run `npm install` then `npx expo start`.
3. Use Android Emulator with `http://10.0.2.2:8000`, iOS Simulator with `http://localhost:8000`, or set `EXPO_PUBLIC_API_URL` to your computer's LAN IP for a physical phone on the same Wi-Fi.
4. Open the app with Expo Go or an emulator. Sign in with a verified Forge account, or choose **Create account** to register a requester account directly in the app. New accounts must verify their email before signing in. Approver accounts remain administrator-provisioned.

Tokens are stored in Android Keystore / iOS Keychain through Expo SecureStore. Web preview uses tab-scoped session storage. Signup uses Forge's shared account store, password policy, duplicate-email checks, and email verification. Public signups always receive requester access; approver accounts remain administrator-provisioned. Server-side role abilities restrict what each token can do; the API records decisions to the same transactional audit trail as web actions.

## Checks and release notes

Run `npm run typecheck`. From the Forge project run `docker compose --profile test run --build --rm test` to test API roles and audit history. Production needs HTTPS, a production API URL, managed signing credentials, and device testing on both platforms.
