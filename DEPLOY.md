# Vikka Studies — Studies + Roommate launch checklist

## 1. Deploy (computer par, is folder me)
```
npm i -g firebase-tools
firebase login
firebase use roommate-b1018
cd functions && npm install && cd ..
firebase functions:secrets:set ANTHROPIC_API_KEY      # apni Claude API key paste karo
firebase deploy --only firestore:rules,firestore:indexes,functions,storage,hosting
```
- AI features (7-din mock test, PYQ practice) ke liye Firebase project **Blaze plan** par hona chahiye.
- `functions/index.js` me `REGION = "us-central1"` hai. Agar aapka Firestore Mumbai (`asia-south1`) me hai to usko badal kar dobara deploy karo.
- AI kharch: har student roz 3 AI calls tak, sab milakar roz 150 tak (ab 3 per student aur 150 total roz). Badalna ho to Firestore `appConfig/ai` me `perUser` aur `globalDaily` (numbers) daalo; 0 = AI band.

- **AI mock test**: goal set hone ke 7 din baad, phir har 7 din me ek (server `aiMockState/{uid}` me slot rakhta hai). AI mentor hata diya gaya hai.
- **Mera Course (file upload)**: Firebase Console → Storage → "Get started" ek baar karo, phir `storage.rules` deploy hota hai (`--only storage`). Har student ki max 10 files, 5 MB each, sirf wahi dekh sakta hai.
- **AI na chale to**: Firebase Console → Functions → Logs me `claude API error` dekho (key galat / credit khatam / model).

## 2. Firebase Console me
- Authentication → Sign-in method → **Google → Enable**.
- Authentication → Settings → **Authorized domains** me apna site ka domain add karo.

## 3. Vikka Team panel me (vikka/index.html)
- **Notice → "Poster QR ka link"**: app ka link daalo (QR yahi kholega, jab chaho badlo).
- **Cable tab**: limit 50 pehle se default hai (appConfig/cable na ho tab). Badalna ho to yahin se.
- **Refer tab**: 5 dost pure hone par address yahin dikhta hai.

## 4. Poster QR
QR ka address hai: `https://<aapka-domain>/go.html`. Domain sahi nahi ho to QR dobara banwao.

## 5. Offer ke niyam (jaise app me laga hai)
- Pehle 50 students: join karo, **7 din roz app kholo** (login ke 7 alag din) → cable. Team "Cable" tab me din (x/7) dekh kar bhejti hai.
- Refer: dost aapke link (`?ref=CODE`) se join kare aur 7 din app use kare. 5 dost pure hone par address bharne ka button khulta hai.
- 7 din ginti `userPoints.totalLogins` se hoti hai, Firestore rules isse change nahi hone dete.

## 6. Launch se pehle test (5 min)
1. Naya account banao → dashboard par cable banner + refer card dikhe.
2. Refer link (card se copy) incognito me kholo → naya account banao → pehle account me dost dikhe (0/7).
3. QR scan karo → app khule. Phir Notice me link badlo → QR dobara scan karo → naya link khule.
4. Vikka Team → Cable / Refer tab khulte hain.

## 7. Vikka Team access (zaroori)
Firebase Console → Firestore → `appConfig` → document `team` → field `adminUids` (array) me apne account ka UID daalo (Authentication tab me milta hai). Iske bina Vikka Team panel, QR link badalna aur Cable/Refer tabs nahi chalenge.

## 8. Ek device = ek account
- Naya account banate waqt aur har login par check hota hai. Pehla account device ko lock kar leta hai.
- Test karte waqt apne hi device par 2 account nahi chalenge. Lock hatane ke liye: Vikka Team → Notice → "Device lock hatao" me us account ka UID (Users list me "UID copy") daalo.
- Limit: browser ka data saaf karne, incognito ya doosra browser use karne par naya device ban jata hai. Ye web app ki seema hai.

## 9. Ads par direct Order (naya)
- Vikka Team → **Ads** tab → "Naya ad": title, photo **file se upload** (apne aap chhoti ho jati hai) ya image link, website link, price, aur **🛒 Direct Order button** (ON/OFF). Aap kitne bhi ad ek saath chala sakte hain (har 5 sec me badalte hain).
- Student ad par **"🛒 Order karo"** dabata hai → naam, mobile, address apne aap bhar jata hai (pehle se save ho to), **location** phone se li jati hai (Allow dena hota hai) → ek click me order. Banner par click / **🌐 Website** button se website bhi khulti hai.
- Team → **Orders** tab (🛒): naam, mobile, address, 📍 Google Map, Call / WhatsApp / Copy, status (Naya → Confirm → Delivered / Cancel), CSV export. Naya order aane par red dot + toast.
- Student ko sirf apni orders dikhti hain ("Meri pichhli orders" order sheet me).
- Deploy: `firebase deploy --only firestore:rules,hosting` (naye rules zaroori hain: `ads`, `adOrders`).
- Photo ads ke document me hi save hoti hai (Storage ki zaroorat nahi), isliye photo ~150 KB tak chhoti kar di jati hai.

## 10. Current Affairs — date ke hisab se (naya)
- Vikka Team → Overview → **Current Affairs add / schedule** (`vikka/daily-affairs.html`): kisi bhi date ki post pehle se daalo. Wo post **us date par (India time) apne aap students ko dikhti hai** — rule server ki date se check karta hai, to phone ki date badalne se aage ki post nahi khulti.
- Students ko Current Affairs tab me pichhle 7 din ki posts date-chips ke saath dikhti hain.
- **Reminder**: Team dashboard ke Overview me roz check hota hai — aaj, **1 din pehle (kal)** aur **2 din pehle (parso)** ki post na bani ho to laal reminder dikhta hai (aur "🔔 Reminder notification ON" dabane par phone/browser notification bhi aata hai). Ye tab chalta hai jab Team ka dashboard khula ho / installed app chale.
- Purani `dailyAffairs/latest` post sirf tab dikhti hai jab pichhle 7 din me koi nayi post na ho.
- Deploy: `firebase deploy --only firestore:rules,hosting`.

## 11. App apne aap update (naya)
- Naya version deploy hote hi app **apne aap update ho jata hai** (upar "🔄 Naya version aaya — app update ho raha hai…" dikhta hai). Agar student us waqt kuch type kar raha ho ya order sheet khuli ho to turant reload nahi hota — "Update karein" banner dikhta hai, taaki likha hua na jaye.
- **Version number ab apne aap badalta hai**: `firebase deploy` se pehle `scripts/stamp-version.js` khud chalta hai (firebase.json ke `predeploy` se) aur `service-worker.js` ka `CACHE_NAME` naya bana deta hai. Haath se kuch nahi badalna.
- Firebase CLI ke bina (jaise GitHub Pages) deploy karo to push se pehle ek baar `node scripts/stamp-version.js` chala do.
- App har 30 minute aur wapas kholne par naya version dhundta hai.
