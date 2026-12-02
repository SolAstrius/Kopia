# Exam push notifications

The service polls the default non-Guest CampusNet study programme for each active CampusPlus user every ten minutes. The first successful read establishes a silent baseline. Subsequent new or corrected published exam grades enqueue one notification per registered device. Missing rows are retained in the baseline so temporary omissions do not generate duplicate alerts when a row returns. Rows are identified by programme, semester, course, assessment and date, independently of the grade-dependent parser IDs.

Monitor snapshots and device tokens are encrypted in SQLite. Baseline replacement and outbox insertion use one transaction. Delivery retries back off up to one hour; queued notifications expire after seven days. Invalid APNs tokens are removed. Explicit CampusNet logout cascades to the associated device and its queued notifications. Moving an APNs token to another user drops the old user's queue.

CampusNet sessions use the same per-session serialization lock for foreground and background operations. Expired upstream sessions are reauthenticated once with the previously encrypted credentials. Authentication failures back off for an hour; transport failures retain data and retry in ten minutes. SECANDA tokens are renewed every ten minutes when near expiry, using a shared per-user lock with foreground requests; rotating refresh tokens are immediately persisted. Upstream revocation/password changes can still require another login.

## iOS setup

Build 6 includes expo-notifications and the `aps-environment=development` entitlement. A Release configuration signed with an Apple Development profile uses the APNs sandbox. This is intentionally represented by `extra.apnsEnvironment=development` in app.json. For App Store/TestFlight, change this value and the entitlement to production, sign for distribution and configure an APNs key permitted for that environment.

Server environment:

```
APNS_KEY_PATH=/etc/campusplus/apns.p8
APNS_KEY_ID=<Apple Key ID>
APNS_TEAM_ID=<Apple Team ID>
APNS_TOPIC=com.vladimirlezhnev.campusplus
```

Keep the .p8 file out of source control, mode 0640, owner root, group campusplus. Restart the service after configuration. `APNS_TOPIC` must match the app's bundle identifier.

From build 8, KOPIA requests the iOS notification permission once after login. The device-wide local flag is saved before opening the system dialog; denial is never followed by another invitation or a settings nag. There is no enable button. Existing grants register silently; manually revoked permissions remove the saved device registration on foreground. The device token registers directly with the backend; Expo's hosted push service and an EAS project are not required. Tapping a notification opens Study → Results → Exams. The lock-screen payload contains a count and a generic message, without names or grades.

## API

Authenticated with the opaque CampusNet bearer token; these routes do not contact upstream CampusNet:

- GET /v1/notifications/status → data {pushConfigured, intervalMinutes:10, checkedAt, error}
- POST /v1/notifications/device with {token, environment:"development"|"production"} → data {registered, pushConfigured}
- DELETE /v1/notifications/device with {token} → 204

The monitor runs independently of app foreground/background state. iOS notification permission and a valid APNs key are required for delivery. An offline device receives notifications subject to Apple's delivery policy.
