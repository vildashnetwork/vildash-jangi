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

Chat photo, document, and voice uploads require `CLOUDINARY_CLOUD_NAME`,
`CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET` in `backend\.env`. The secret stays
on the backend; uploads are signed and limited to 10 MB.

    npm test
    npm run dev

MongoDB must be a replica set (MongoDB Atlas is supported) for safe savings withdrawal reservations.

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

## How it works
1. The first account to register becomes the administrator.
2. Other people register and wait for the administrator to allow access.
3. Members choose a full name (2,000 FCFA per round) or a half name (100 FCFA per round).
4. The administrator creates a daily, weekly, or monthly cycle; members join before it starts.
5. Members draw a turn and may reshuffle once. Twenty half names share one full-name turn.
6. Members pay each round by MTN MoMo or Orange Money through MeSomb.
7. The administrator records or sends each payout after the required contributions arrive.
8. Approved members can use the live group chat, share photos and files, and record voice messages in the mobile app.
9. Administrators can export transaction CSV reports for a selected date range.
10. Members can contribute to personal savings or the separate assistance pool. Savings withdrawals are automatically sent to the member's registered number only when their available balance covers the request; assistance payouts are not enabled.
11. Push notifications are sent for approvals, announcements, and new group messages.

Every member collects exactly what they pay in over the cycle.

## Before real money
- Confirm the MeSomb calls in `backend/src/mesomb.js` against your working integration and the SDK docs.
- Use your MeSomb keys, set `PAYMENTS_MODE=live`, and test one small payment and one failed payment.
  Check that a pending payment turns into success by itself.
- Check who pays MeSomb fees, and that your MeSomb balance can cover payouts.
- Serve the backend over HTTPS.
- Check the legal rules that apply to collecting and holding members' money in Cameroon.

## Not included yet
Late fees (disabled), Google sign-in, live calls, assistance payouts, app icon.
