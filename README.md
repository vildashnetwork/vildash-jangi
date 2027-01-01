# Vildash Network Jangi

Vildash Network Jangi is a React Native/Expo app with an Express API, MongoDB storage,
MeSomb mobile-money payments, member approvals, cycle administration, and a live member chat.

## Run the backend

From the project root:

    cd backend
    npm install
    copy .env.example .env

Set `MONGODB_URI` and a `JWT_SECRET` of at least 32 characters in `backend\.env`. The
first account to register is automatically approved and becomes the administrator;
members who register later wait for approval. Keep the backend private until the
intended administrator has registered.

Chat photo and video uploads require `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`,
and `CLOUDINARY_API_SECRET` in `backend\.env`. The secret stays on the backend;
uploads are signed and limited to 50 MB each.
Group video calling uses LiveKit on the web and in native apps. Set `LIVEKIT_URL`,
`LIVEKIT_API_KEY`, and `LIVEKIT_API_SECRET` in `backend\.env`; without all three,
calls are unavailable. Web calls require HTTPS and browser camera/microphone
permissions. Keep the API secret on the backend.

    npm test
    npm run dev

MongoDB must be a replica set (MongoDB Atlas is supported) for atomic cycle replacement and safe savings withdrawal reservations.

On startup, the backend migrates active payment records into unique month/turn reservation locks and removes the previous payment indexes. Historical duplicate pending or successful payments are preserved; their affected slots are blocked and logged for reconciliation rather than discarded.

## Run the mobile app

In a second terminal, from the project root:

    cd mobile
    copy .env.example .env
    npm install
    npm start

Set `EXPO_PUBLIC_API_URL` in `mobile\.env` to the backend URL reachable by the device
(for example, `http://192.168.1.10:4000` on the same Wi-Fi network). Android emulators
can use `http://10.0.2.2:4000`; `localhost` on a physical phone points to the phone.
Push notifications require an EAS project ID and a physical-device development or
production build; configure EAS in `mobile` with `npx eas-cli build:configure` before
testing them. The generated EAS project ID must be present in `app.json`.
Web chat notifications use the `WEB_PUSH_VAPID_PUBLIC_KEY` and
`WEB_PUSH_VAPID_PRIVATE_KEY` pair in `backend\.env`; generate a pair with
`npx web-push generate-vapid-keys` if one is not already configured. Keep the
private key on the server; the app fetches only the public key for browser
subscriptions. Web push requires HTTPS in production (localhost is allowed for
development). Web sign-in is restored from browser storage after reload and remains
valid for 30 days; signing out removes the saved session. Native sign-in continues
to use secure device storage.
Native LiveKit calls need a custom development or production build (Expo Go does
not include the WebRTC native module). Browser calls use LiveKit directly and need
HTTPS plus camera and microphone permissions.

## Passkey sign-in

Members can enroll passkeys from **Profile** after confirming their password. After
enrollment, sign-in requires a passkey; passwords are accepted only in the passkey
recovery flow, which replaces the old passkeys and creates a new one before issuing
an app session. Passkeys use the device's biometric or screen-lock prompt; biometric
data never reaches this app or server. Existing sessions still expire after 30 days,
but passkey-enabled accounts must unlock with their passkey on each app/browser
reopen or return from the background.

Configure `PASSKEY_RP_ID` as the web app's hostname and `PASSKEY_ORIGINS` as a
comma-separated list of exact HTTPS web origins in the backend environment. For
local web development, use `localhost` and the Expo web origin. Do not include
paths or trailing slashes. Android additionally needs `PASSKEY_ANDROID_ORIGIN`
set to `android:apk-key-hash:<base64url-sha256-signing-cert-hash>`; iOS uses the
configured HTTPS origin.

Native passkeys require the installed app and website to be associated. The iOS
associated domain is configured for `vildash-jangi-web.onrender.com` in `app.json`.
Before enabling native passkeys in production, publish valid
`/.well-known/apple-app-site-association` and `/.well-known/assetlinks.json` files
on that same website host using the Apple Developer Team ID and the Android app's
release-signing certificate SHA-256 fingerprint. Then create a new native build.
Passkey sign-in and recovery require HTTPS in production.

## How it works
1. The first account to register becomes the administrator.
2. Other people register and wait for the administrator to allow access.
3. Members choose a full name (2,000 FCFA per monthly contribution) or a half name (100 FCFA per monthly contribution).
4. The administrator creates one current monthly cycle by choosing its start and end months. Creating a replacement archives the previous open cycle. An active cycle must finish its payouts before a replacement can be created.
5. Approved members join the current cycle before it starts. If it has started, members may still join until the first draw or payment, and payout intervals recalculate from the updated roster; the roster locks afterward. The cycle duration must divide evenly by the payout turns. For example, 3 full names across 12 months means one payout every 4 months and 24,000 FCFA per full name; 60 half names have the same 3 turns, with 1,200 FCFA per half name. Twenty half names share one full-name turn.
6. Members spin the 3D payout-card carousel to reveal a server-assigned turn and may reshuffle once before locking their position.
7. Members select one or more unpaid cycle months and see each month’s status and the combined contribution, MeSomb charge, late fine, and total before paying. Multiple selected months are sent as one payment request. A paid or pending month cannot be charged again; the backend also enforces this rule. Monthly contributions are due by the 27th. The MeSomb charge is calculated at 100 FCFA per 1,000 FCFA of contribution; a 100 FCFA daily late fine starts on the 28th and accrues until that month is paid.
8. Members pay each month by MTN MoMo or Orange Money through MeSomb.
9. After the required contributions arrive, the administrator sends each payout by MeSomb to the member’s registered MTN or Orange number. Cash payouts are not supported.
10. Approved members can use the live group chat with presence and last-seen status, member mentions with privacy-gated Jangi summaries, per-person read receipts, replies, reactions, polls with voter identities, shared-media browsing, safe link previews, photos/videos, and three-person video calls. Administrators can set the shared chat theme and background; members can manage chat and call alerts.
11. Administrators can export transaction CSV reports for a selected date range.
12. Members can contribute to personal savings or the separate assistance pool. Savings withdrawals are automatically sent to the member's registered number only when their available balance covers the request; assistance payouts are not enabled.
13. Push notifications are sent for approvals, announcements, and new group messages; group announcements are also available from the in-app notifications bell. Light/dark appearance is saved on the device.

Each member's total cycle contributions match their scheduled payout; MeSomb charges and late fines are additional payment costs.

## Before real money
- Confirm the MeSomb calls in `backend/src/mesomb.js` against your working integration and the SDK docs.
- Use your MeSomb keys, set `PAYMENTS_MODE=live`, and test one small payment and one failed payment.
  Check that a pending payment turns into success by itself.
- Check who pays MeSomb fees, and that your MeSomb balance can cover payouts.
- Serve the backend over HTTPS.
- Check the legal rules that apply to collecting and holding members' money in Cameroon.

## Not included yet
Google sign-in, assistance payouts, app icon. Live video calling requires the
optional LiveKit environment values; native calls also require a development or
production build.
