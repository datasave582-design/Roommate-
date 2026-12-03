# Vikaa Studies — Studies + Roommate

**Padhai bhi, Roommate ka hisaab bhi — ek app mein.**

Vikaa Studies ek combined app hai. Isme Study Hub / Student Corner ke saath Room Admin, Roommate aur PG / Hostel features bhi hain. Dono main modules saath rahenge; branding Vikaa Studies rahegi.

## 🆕 Google login · Free cable (pehle 50) · Help/Shikayat · Galat shabd filter
- **Google (Gmail) login**: login aur register dono screens par "Google (Gmail) se …" button. Naye Google user se **mobile number zaroor** liya jata hai (profile tabhi banta hai). Mobile baad me bhi ❓ → **📱 Mobile** (ya Student profile me "Add karo / Badlo") se add/badal sakte hain.
  - **Firebase Console me ek baar**: Authentication → Sign-in method → **Google → Enable**; Authentication → Settings → **Authorized domains** me apni site ka domain add karo (nahi to "unauthorized-domain" error aayega).
- **FREE C-to-C fast charging data cable — abhi SABKE liye** (naya app hai, isliye koi seema nahi; har role): join karte hi number milta hai, dashboard ke upar banner me **address bharo**. Vikaa Team → **🔌 Cable** tab me offer **ON/OFF** aur **Limit** (0 = sabke liye) badal sakti hai (`appConfig/cable`). Counter + claim ek transaction me likhe jate hain, rules `getAfter()` se cross-check karte hain (ek account = ek claim). File `js/cable.js`.
- **Chat group ka naam**: Vikaa Team → **Notice** tab → "Chat group ka naam" (`appConfig/chat.groupName`). Sabke chat me turant badalta hai.
  - Vikaa Team → **🔌 Cable** tab: naam, phone, address, "Bheji mark karo" (+ tracking note), CSV export. Bhejne se pehle duplicate account/address check kar lo.
- **❓ Help / 📝 Shikayat**: har dashboard + chat ke header me ❓. Sheet me FAQ, sawal/shikayat bhejna (category ke saath), **Meri requests** (team ka jawab dikhta hai), **Mobile**. Login se pehle landing par bhi "Help" (sirf FAQ). Blocked user "Team ko likho" se appeal kar sakta hai. Naya file `js/support.js`, collection `complaints`.
  - Vikaa Team → **🆘 Help** tab: khuli/hal shikayatein, "Jawab + Hal", dobara kholo.
- **Galat shabd (gaali) band**: `js/badwords.js` (Hinglish + English + Devanagari; `m a d a r c h o d`, `ch0ut1ya`, `fuuuck` jaisi chaalbaazi bhi pakadta hai). Group chat, personal chat, shikayat/help, naam (register / Google), cable address me message **jata hi nahi**. Naye shabd us file ki lists me jodo. Ye browser-side filter hai; rules me sabse bure shabdon ka ek extra single-line backstop hai (chat + shikayat).
- Bug fix: `onMockResult` (functions) me null topic par crash hota tha. Register ke dauran home page ka beech me "flash" hona band.
- **Deploy**: `firebase deploy --only firestore:rules,functions,hosting` (rules me `complaints`, `cableCounter`, `cableClaims` naye hain).

## ⭐ Daily points · 💬 Mukharji Nagar chat · ⬇ Export · 🚫 Block
- **Daily login points**: Room Admin / Student ko har din (India time, raat 12 baje se) pehle login par **+10 points**, header me `⭐ total`. `userPoints/{uid}`; rules khud amount aur din check karte hain (cheating nahi). Points ka use (gift / leaderboard) abhi nahi joda.
- **Chat** (`chat/index.html`, header ka 💬): **Mukharji Nagar** group (har login user baat kar sakta hai) + **Personal chat** (group me kisi ke naam par tap → 1-to-1). Personal chat sirf un do logon ko dikhti hai (Vikaa Team bhi nahi padh sakti). Block (dono taraf se band) / Unblock button. Group message apna ya team delete kar sakti hai.
- **Vikaa Team**: Users tab me **Block / Unblock** (blocked user ka app aur chat band, lock screen), har tab me **Export CSV** (users+points, rooms, PG/Malik, gifts) + Overview me "Sab export karo".
- Naye files: `chat/index.html`, `chat/chat.js`, `js/chat-data.js`, `js/points.js`. **Index bhi deploy karo**: `firebase deploy --only firestore:rules,firestore:indexes,hosting` (personal chat inbox ko naya index chahiye).

## 📢 Ads (Vikaa Team ki kamai, default OFF)
- `/vikaa/` → **Ads** tab: master **ON/OFF** (`appConfig/features.adsEnabled`), naya ad (title, image link, text, click link, kahan dikhana: Home / Room / Studies / PG-Malik), pause, delete, clicks ginti.
- **Multi ads**: ek jagah ke liye kai ads ho to 5 second me ghoomte hain (dots ke saath). Mobile pe full-width, desktop pe image + text side-by-side.
- **OFF** (ya us jagah ka koi active ad nahi) = slot `display:none`, app bilkul pehle jaisa. Ads "Ad" tag ke saath dikhte hain.
- Image link `https://` hi chalta hai (Firebase Storage upload nahi). Naye files: `js/ads.js`. Rules: `ads` collection naya, `appConfig/features` me `adsEnabled`.
- Deploy: `firebase deploy --only firestore:rules,hosting`

## 🏘️ PG / Hostel / Makan Malik (ready, default OFF)
Feature poora bana hua hai, lekin **Vikaa Team ke ON karne tak band** rehta hai.
- **ON/OFF**: `/vikaa/` → **PG/Malik** tab → ON / OFF button (`appConfig/features.landlordEnabled`). OFF me: home par card nahi dikhta, naya register aur naya connect band (rules bhi rokte hain). Jo room pehle se connect hai wo disconnect kar sakta hai.
- **PG / Hostel / Makan Malik register**: home par card (sirf ON me) → register → apna PG/Hostel/Makaan ki details bharo (`landlord/dashboard.html`).
- **Alag code har ek ke liye**: Vikaa Team → PG/Malik tab → **Code banao** (PG-XXXXX / HS-XXXXX / MM-XXXXX, unique, ek baar banta hai). Code Makan Malik ke dashboard me dikhta hai (Copy / WhatsApp).
- **Room Admin connect**: Room Admin → More tab → **PG / Hostel / Makan Malik** → code daalo → Connect. Jab chahe Disconnect / naye code se dobara connect. PG app par nahi hai to wahi se invite bhej sakta hai.
- Makan Malik ko connected rooms (room naam, Room Admin naam/phone) dikhte hain; room ka hisaab/expenses nahi dikhte.
- Naye files: `js/property-data.js`, `landlord/dashboard.html`, `landlord/dashboard.js`.
- **Deploy zaroor**: `firebase deploy --only firestore:rules,hosting` (rules me `appConfig/features`, `properties`, `propertyCodes`, `propertyLinks` naye/badle hain).
- ON karne ke liye pehle se koi Firestore setup nahi chahiye — sirf Vikaa page ka button.

## 🧭 Home page, Student Corner & Vikaa Team page
- **Home page** par ab sirf 2 cards: **Room Admin** aur **Student Corner** (Makan Malik hata diya; PG / hostel / makan malik se connect karna baad me).
- **Student Corner** = padhai (Studies) pehle. Bina room ke app seedha Studies me khulta hai; room join karna ho to upar "🏠 Roommate" dabao aur Room Admin ka code daalo. (Andar ka role purana `roommate` hi hai — purane accounts ab bhi chalte hain.)
- **Room Admin** akele bhi room chala sakta hai; roommate add karna ho to Roommates tab me code **Copy / WhatsApp** se bhejo, request aayegi, Accept karo.
- **Vikaa Team page**: `/vikaa/` (home page par link nahi). Team member apne normal account (email/password) se wahi login karta hai.
  1. Account pehle kisi bhi role se register karo, phir **UID** copy karo (Vikaa page ka "Ye account team me nahi hai" screen UID dikha deta hai).
  2. Firebase Console → Firestore → `appConfig` → document `team` → field `adminUids` (array) me UID add karo.
  3. Team page me: **Overview** (users/rooms/gifts ginti), **Users** (list, phone/email se dhundo, UID copy), **Rooms** (room + members), **Gifts** (claim "sent" mark + note), **Notice** (sab students ko gift message).
  - Team ko rooms ke expenses/payments nahi dikhte — sirf room info aur members. Students ka study data private hi rehta hai.
  - Mock tests pehle jaise: team account se Studies → Practice → Team Tools.
- Rules badle hain (team ke liye read + gift claims/message) → `firebase deploy --only firestore:rules` zaroor chalao.

## 🔄 Update — Splitwise-style balance + Roommate / Studies switch
**Balance ab expense bharne wale ko bhi gino me leta hai**
- `balance = (jo expense apni jeb se bhara) + (payments/settlements diye − mile) − (apna share)`
- Admin ne ₹700 bhare, 2 log barabar split → Admin **+₹350 Credit**, Roommate **₹350 Due**, "Suggested Settlements" me `Roommate → Admin ₹350` dikhta hai.
- **Record Payment** me ab "Kisne diya" ke saath **"Kisko diya"** (Paid To) bhi hai. Purane payments (jisme Paid To nahi tha) ko "Room Admin ko diya" maana jaata hai.
- **Mark Completed** (settlement) ab balance ko sach me settle karta hai; settlement us mahine ke saath save hota hai.
- Roommate ke Balance tab me "Kisko kitna dena hai" list aati hai. Rules me koi badlav nahi.
- **Removed roommate**: "room se hata diya" screen par ab **"Naye room me join karo"** button hai — ye purana room profile se hata deta hai, phir naye room ka code daal sakta hai. Admin dobara approve kare to usi room me wapas bhi aa sakta hai.

**Roommate | Studies switch** (dono Admin aur Roommate dashboard me, upar): 🏠 Roommate me sirf room ka hisaab (Home/Expenses/Balance), 📚 Studies me sirf Study Hub — dono mix nahi hote. Choice us device pe yaad rehti hai. Naya file: `js/mode.js`.
**Bina room ke bhi Studies**: Room banane / join karne wali screen par "📚 Sirf Studies use karo" button hai — app sirf Study Hub ke saath khulta hai. Upar "🏠 Roommate" dabane par wapas room banane/join karne ki screen aa jaati hai.

## ✅ Fix pass (Dec 2026) — kya theek hua
**Bugs fixed**
- **Join request dikhta hi nahi tha**: Room Admin pending user ka profile padh nahi sakta tha (rules deny). Ab request me naam + phone saath jaata hai.
- **Removed roommate ko access bana rehta tha**: rules ab sirf *active* member ko room padhne dete hain; removed roommate ko "room se hata diya gaya" screen dikhti hai.
- **Roommate ke Expenses tab me sirf 6 entries**: ab poori mahine ki list.
- **2 tab kholne par Firestore error** (single-tab cache) → multi-tab cache.
- **Service worker purani files serve karta tha** (cache-first) → ab network-first, offline pe cache.
- Register ke beech me fail hone par half-account bachta tha → rollback.
- Profile load fail hone par page atak jaata tha → Retry screen.
- Study Hub: ek saath 14 listeners ke karan baar-baar flicker / typing mid-way wipe → batched render.
- Notification create rule tight ki; Cloud Function me bad-JSON guard; Node 22.
- Stale duplicate root `dashboard.js` hata diya.

**Theme**: naya ink-indigo + marigold look, mobile pe floating bottom nav, desktop (≥900px) pe sidebar, tablet pe wide grids, focus rings, reduced-motion.

**Zaroori:** rules badle hain → `firebase deploy --only firestore:rules` zaroor chalao, nahi to join-request fix kaam nahi karega.

## What's built in this phase
- Landing page with 3-role selection (Room Admin / Makan Malik / Roommate)
- Email/password auth: register, login, logout, forgot password
- **Room Admin**: create room (unique room code), approve/reject join requests,
  add/archive expenses (equal or custom split, shared or personal), record
  payments, live balance dashboard, auto-suggested settlements, notifications,
  remove roommate (soft — history kept)
- **Roommate**: join-by-code flow with pending-approval state, read-only
  dashboard (balance, share, room expenses, rent info, notifications)
- Money handled in integer paise everywhere (no floating-point drift)
- Firestore Security Rules are the real authorization layer — role, adminUid,
  and ownerUid can never be changed from the browser
- PWA shell (manifest + service worker) with install prompt and offline app-shell caching

**Not yet built (Phase 2):** Landlord/Makan Malik portal (properties, rooms,
tenants, rent, notices), CSV/print reports, FCM push notifications, room-code
regeneration, expense editing (archive works; edit doesn't yet).

## Deploy steps

1. **Install Firebase CLI** (if you haven't): `npm install -g firebase-tools`
2. **Login & select the project:**
   ```
   firebase login
   firebase use roommate-b1018
   ```
3. **Enable Email/Password sign-in** in Firebase Console → Authentication → Sign-in method.
4. **Deploy security rules & indexes:**
   ```
   firebase deploy --only firestore:rules,firestore:indexes
   ```
   ⚠️ Test the rules in the Firebase Console Rules Playground before going live —
   review each collection's allow/deny against a few real create/read/update calls.
5. **Deploy hosting** (or upload this folder to any static host):
   ```
   firebase init hosting   # point public dir to this folder
   firebase deploy --only hosting
   ```

## File map
```
index.html              landing + login/register
manifest.json, service-worker.js, icon-192.png, icon-512.png   PWA
firestore.rules          security rules (all collections)
firestore.indexes.json   composite indexes actually used by the app
js/firebase-config.js    Firebase init (your config, already filled in)
js/auth.js               register/login/logout/reset + role-based route guard
js/common.js             money (paise) helpers, toast, validation, PWA install
js/room-data.js          all room/expense/payment/balance/settlement logic
js/mode.js               Roommate / Studies switch
js/badwords.js           galat shabd filter
js/support.js            Help / Shikayat / Mobile sheet
js/cable.js              pehle 50 students ko free cable
vikaa/index.html + team.js   Vikaa Team dashboard (not linked from home)
css/style.css, css/study.css   theme (responsive)
js/study.js, study-ai.js, study-papers.js   Study Hub
functions/index.js       Cloud Functions (AI proxy, mock counters)
admin/dashboard.html+js  Room Admin app
roommate/dashboard.html+js  Roommate app
```

## 📚 Study Hub (new)
A private "Studies" section (top switch) for both Room Admin and Roommate (`js/study.js`, `css/study.css`):
- **Goals**: UPSC (IAS), IPS, UPSSSC PET, SSC CGL/CHSL, Banking, Railway, NEET, JEE or Custom — syllabus topics auto-added, tap to mark todo → doing → done, % progress, exam countdown
- **Aaj**: morning motivation quote, streak, daily tasks with time + duration (repeat 7/30 days), completion ring
- **Focus**: Pomodoro-style timer (25/45/60/90), auto-saves study time per subject
- **Notes**: create/edit/search/pin by subject
- **Progress**: 7-day study chart, week-vs-last-week improvement, subject-wise time, mock-test score log with ▲▼ trend
- Reminders & morning alert use the browser Notification API (work while the app is open/installed; background push needs FCM — next phase)

Deploy the updated rules: `firebase deploy --only firestore:rules`

## 🤖 AI features (mock tests, PYQ-style practice, AI mentor)
Claude API ki key browser me kabhi nahi jaati — Firebase Cloud Function (`functions/index.js`) use hota hai.
1. Firebase project ko **Blaze plan** par rakho (Cloud Functions ke liye zaroori)
2. `cd functions && npm install && cd ..`
3. `firebase functions:secrets:set ANTHROPIC_API_KEY`  (apni Claude API key paste karo)
4. `firebase deploy --only functions,firestore:rules,hosting`
Limit: har student ko roz 3 AI calls aur sab milakar roz 150 (functions/index.js ya Firestore appConfig/ai {perUser, globalDaily}).

Naya: Focus Score + drift alerts, Levels/XP + Weekly Champion badge, 7-din AI mock test, PYQ-style practice, Question Bank (galat sawal auto-save). (AI Mentor hata diya.)

## 🎁 Team gifts & 📂 Private old papers
- **Gifts**: Weekly Champion hafte par student "Claim" dabata hai → `giftClaims/{uid_weekStart}` (status "pending"). Team Firebase Console me claims dekhe, `status: "sent"` aur optional `giftNote` likhe (student ko app me dikhta hai). Sabko dikhne wala message: document `appConfig/gifts` → `{ message: "..." }`. Team ka naam `TEAM` constant (js/study.js) me badlo. Note: Champion status client par calculate hota hai, isliye gift dene se pehle claim verify karo.
- **Old papers**: PDF/photo/doc (25MB tak), single upload ya "Last 5 saal". Files browser ke IndexedDB me, har user ke liye alag database (`studyPapers_<uid>`). Server par kuch upload nahi hota.

## 🏆 Team mock tests, Join counter, weak topics & study plan
1. Firebase Console → Firestore → collection `appConfig` → document `team` → field `adminUids` (array) = team members' user UIDs (Authentication tab me milta hai). Kisi bhi role ka account ho sakta hai.
2. Team member login kare → **Practice** tab me "🛠️ Team Tools" dikhega → "➕ Naya Mock" (title, exam, time, open/close, sawal text format: `Q:`, `A)`–`D)`, `Ans:`, `Exp:`, `Topic:`; sawalon ke beech khali line).
3. Students ko Today tab me banner + notification (app khula ho) milta hai; "Join Karo" se join count badhta hai; test sirf khulne ke baad, ek hi baar, timer ke saath. Join/submit window rules me enforce hai.
4. Cloud Functions (`onMockJoin`, `onMockResult`) join count aur topic-wise accuracy count karte hain. `REGION` (functions/index.js) apne Firestore location se match karo, phir `firebase deploy --only functions,firestore:rules`.
5. Weak topics: student ke apne tests + sab students ke Vikaa mock results → Progress tab me "🧭 Meri Padhai Ka Plan" → ek tap me 7 din ke tasks.
Note: mock practice-level hai — score phone se bhejta hai, isliye ranking/inaam sirf result ke bharose na do.


## Vikaa Tools and Focus Integrity (v17)
- Student Studies includes a Tools tab linking to PDF merge/split, images-to-PDF, image resize/compress, exam photo sizing, and quick calculators.
- Image processing runs locally in the browser. PDF operations use pdf-lib from a CDN and need an internet connection on first load.
- Focus timer pauses when the page becomes hidden and asks for a periodic focus confirmation. This is a deterrent, not proof of real-world studying; client-side checks cannot prevent a determined user from tampering.
