# Fix log — Vikka Studies (Android / Home Tools build)

## Bugs fixed
1. **Practice tab gayab tha** (`js/study.js`): tab list se hata diya gaya tha, code maujood tha. AI Mock, PYQ papers, Question bank, Team Mocks (join / test / leaderboard) aur 🛠️ Team Tools (naya mock banana) kisi screen se khulte hi nahi the. Tab wapas (`🧠 Practice`).
2. **"Ek device = ek account" band tha** (`firestore.rules`, `js/device.js`): security patch ke baad `deviceLocks` read rule nayi device par error deti thi, aur app error chhupa leti thi → lock banta hi nahi tha. Rule + client dono theek (SECURITY-FIXES.md me detail).
3. **Notifications ON karne ka button nahi tha** (`js/study.js`): Today se Reminders card hat gaya tha, to system notifications kabhi enable nahi ho sakte the (aur `notifOn` handler null error de sakta tha). Card wapas, handler safe. Team mock / gift unlock banner bhi Today par wapas.
4. **Age calculator me negative din** (`tools/tools.js`): DOB 31 Jan, as-on 1 Mar 2026 → "-2 din". Naya hisab kabhi negative nahi deta. Default "as on" date ab India ki local date (pehle UTC: raat 12–5:30 baje kal ki date dikhti thi).
5. **Images → PDF** (`tools/tools.js`): phone ki photo side me ghoom jaati thi (EXIF), page size photo ke pixel jitna (4000×3000 pt) hota tha, WebP fail hota tha. Ab A4 page, seedhi photo, chhoti file, koi bhi image format.
6. **Exam photo resize**: KB target na milne par bhi "Ready" dikhata tha. Ab saaf warning (PNG me KB kam nahi hota → JPG). Width/height ki range check (1–10000).
7. **Percentage**: marks > total par 116% jaisa jawab; ab error. **Marks calculator**: khaali fields par "0 marks"; ab message.
8. **AI quota jal jaata tha** (`functions/index.js`): Claude call ya JSON parse fail hone par student ka roz ka 1 attempt (3 me se) kat jaata tha. Ab fail par wapas mil jaata hai.
9. **Android icon**: icon me left/top par ~30px safed patti, bottom-right corner kata hua. Saaf kiya + `icon-maskable-512.png` (Android adaptive icon me safed ghera nahi aayega). Manifest: theme color pages se match, shortcuts (Student Tools, Chat), maskable icon.
10. **PDF tools offline**: pdf-lib CDN file ab service worker cache karta hai (pehli baar internet chahiye, uske baad offline bhi).
11. `js/branding.js` har page ka title "Vikka Studies" kar deta tha (Chat / Team ka naam ud jaata tha). Ab sirf "The Roommate" badalta hai.
12. Daily Current Affairs (team page): default date UTC ki thi; non-team user ko ab saaf "Access denied".

## Deploy
```
firebase deploy --only firestore:rules,functions,hosting
```
(Rules aur functions dono badle hain. Service worker cache ka naam v18 hai, purane cache apne aap hat jayenge.)

## Jo maine nahi badla (tumhare faisle ke liye)
- Today screen ka naya "Mission" design waisa hi rakha; sirf reminders + banners wapas jode.
- `tm.nextCheckAt / tm.checks` (Focus timer) declare hain par kahin use nahi hote — adhoora feature lagta hai, harmless.
- Age calculator ka tareeka: DOB me mahine jodkar din ginta hai (Python `relativedelta` jaisa). Month-end DOB par purane tareeke se 1 din ka fark aa sakta hai.
