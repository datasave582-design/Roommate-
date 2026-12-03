# Security patch notes (2026-12-02)

## Applied
- Firestore `deviceLocks` read access is now restricted to the lock owner or Vikaa Team; previously any signed-in user could read all lock records.

## Important limitations / deployment checklist
- This patch is not a complete security certification. Test all flows in Firebase Emulator/Rules Playground before deploying.
- Deploy `firestore.rules` using Firebase CLI or Firebase Console. Updating the ZIP alone does not update the live Firebase project.
- Device ID is browser-generated and can be reset by clearing browser storage, using another browser/profile, or incognito. It is a deterrent, not hardware identity.
- Room-code creation currently occurs in the same transaction as room creation. Firestore rules cannot verify transaction writes via `get()` as if they were already committed; changing this blindly could break room creation. Review this path and migrate to a trusted Cloud Function if stronger issuance protection is needed.
- Review `appConfig/team.adminUids` and Firebase Auth/Cloud Functions IAM. Never grant Team/Admin by trusting client-side role or local storage.
- Review Cloud Functions quotas, App Check, rate limits, API billing caps, and user-facing error paths before production.
- Back up the current live Firestore rules before deploying.

## Correction (follow-up fix pass)
- The earlier `deviceLocks` read rule (`resource.data.uid == request.auth.uid`) errors for a device that has **no** lock yet, so every first read was denied. `js/device.js` swallowed that error, so the lock was never created and "ek device = ek account" stopped working. Rule now allows `resource == null`; a lock owned by another account stays unreadable, and `device.js` treats `permission-denied` as "locked by another account". Works with both the old and the new rules.
- **Redeploy `firestore.rules`** (`firebase deploy --only firestore:rules`) for this to take effect.
