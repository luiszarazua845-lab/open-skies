# Open Skies: publish on the Apple App Store and Google Play

This repo has everything you need to ship to both stores:

| Folder | What it is |
| --- | --- |
| `client/` | The game (React + Babylon.js), with realistic rendering in `client/src/game/realism.ts` |
| `ios/` | Native iPhone/iPad Xcode project (Capacitor 8) |
| `android/` | Native Android Studio project (Capacitor 8) |
| `assets/` | Icon and splash sources; generated icons are already in `ios/` and `android/` |
| `.github/workflows/` | Cloud builds: Android `.aab`/`.apk` and iOS (with optional TestFlight upload) |

**App ID (both stores): `com.luiszarazua.openskies`.** This becomes permanent after your first upload.
To change it, edit `capacitor.config.ts`, `android/app/build.gradle` (`namespace` and `applicationId`),
the `MainActivity.java` package/folder, and `PRODUCT_BUNDLE_IDENTIFIER` in Xcode.

Orientation is locked to landscape, the game runs fullscreen, it works fully offline, and audio pauses when
the app is backgrounded.

---

## 0. Accounts and costs

- **Apple Developer Program**: $99/year at <https://developer.apple.com/programs/enroll/>
- **Google Play Console**: $25 one-time at <https://play.google.com/console/signup>
- New **personal** Google Play accounts must run a **closed test with at least 12 testers for 14 days**
  before they can publish to production. Start that early.

## 1. Daily development loop

```bash
npm ci              # once
npm run dev         # play in a browser at http://localhost:5173
npm run sync        # build the game and copy it into ios/ and android/
```

Always run `npm run sync` before building a native app, or the store build will contain old gameplay.

---

## 2. Google Play (Android)

### A. Get a signed build. Pick one option.

**Option 1: GitHub builds it, no Android Studio needed**

1. Create an upload key once on any computer that has Java:
   ```bash
   keytool -genkeypair -v -keystore upload.jks -alias upload -keyalg RSA -keysize 2048 -validity 10000
   base64 -i upload.jks | pbcopy     # macOS; on Linux: base64 -w0 upload.jks
   ```
   **Back up `upload.jks` and its passwords.** Never commit it.
2. In GitHub go to **Settings → Secrets and variables → Actions** and add `ANDROID_KEYSTORE_BASE64`,
   `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` (`upload`) and `ANDROID_KEY_PASSWORD`.
3. Push, or run **Actions → Android build → Run workflow**. Download the artifact. It contains
   `app-release.aab` (for Play) and APKs you can sideload onto a phone to test.

**Option 2: Android Studio**: `npm run sync && npx cap open android`, then **Build → Generate Signed
App Bundle**. Increase `versionCode` in `android/app/build.gradle` for every upload.

### B. Play Console

1. **Create app**: name *Open Skies*, type *Game*, *Free*.
2. Complete **App content**:
   - Privacy policy URL: publish `PRIVACY.md`. A public GitHub link works, or use GitHub Pages / Google Sites.
   - Data safety: *No data collected or shared*.
   - Ads: *No ads*.
   - Content rating questionnaire: sci-fi violence against non-human creatures.
   - Target audience: 13+ is simplest.
3. **Store listing**: short and full description, a 512×512 icon (resize `assets/icon-1024.png`),
   a 1024×500 feature graphic, and at least 2 landscape phone screenshots.
4. **Testing → Closed testing**: upload the `.aab`, add 12+ tester emails, and wait 14 days.
   Then go to **Production → Create release** and submit for review.
5. Leave **Play App Signing** enabled. Google holds the app signing key, and your `upload.jks` only uploads.

---

## 3. Apple App Store (iPhone and iPad)

### A. One-time setup

1. Enroll in the Apple Developer Program and wait for approval.
2. Go to <https://developer.apple.com/account/resources/identifiers> and register the App ID
   `com.luiszarazua.openskies`. No extra capabilities are needed.
3. In <https://appstoreconnect.apple.com>, go to **Apps → + → New App**: platform iOS, name *Open Skies*,
   and the bundle ID above. The SKU can be `openskies`.

### B. Build and upload. Pick one option.

**Option 1: no Mac needed, GitHub's Mac builds and uploads**

1. App Store Connect → **Users and Access → Integrations → App Store Connect API** → generate a key
   with the **Admin** role, so it can create signing certificates. Download the `.p8` file (one-time
   download) and note the **Key ID** and **Issuer ID**.
2. Find your **Team ID** under developer.apple.com → Membership.
3. Add these GitHub secrets: `APPLE_TEAM_ID`, `APP_STORE_CONNECT_KEY_ID`, `APP_STORE_CONNECT_ISSUER_ID`,
   and `APP_STORE_CONNECT_KEY_P8` (paste the whole `.p8` text, including the BEGIN/END lines).
4. Run **Actions → iOS build**. After about 15 minutes of processing, the build appears in App Store Connect → TestFlight.

Without the secrets, the workflow still compiles the app for the Simulator, which proves it builds.
If GitHub reports that `macos-26` is unavailable, change `runs-on` to the newest `macos-*` image that ships Xcode 26.

**Option 2: on a Mac with Xcode 26+**

```bash
npm ci && npm run sync && npx cap open ios
```

In Xcode, select target **App → Signing & Capabilities**, pick your Team, and keep *Automatically
manage signing* on. Then choose **Any iOS Device → Product → Archive → Distribute App → App Store Connect → Upload**.

### C. Submit for review

1. **TestFlight**: install the build on your iPhone and play every mission. Test in Airplane Mode too.
2. **App Information**: category *Games → Adventure*; complete the age-rating questionnaire
   (infrequent/mild cartoon or fantasy violence).
3. **App Privacy**: *Data Not Collected*. Privacy Policy URL: your published `PRIVACY.md`.
4. **Screenshots**: required for 6.9" iPhone (2868×1320 landscape) and 13" iPad (2752×2064), if you
   keep iPad support. Capture them from the Simulator or a device.
5. Pick the build, fill in the description, keywords and support URL, then **Submit for Review**.

**Review tips (guideline 4.2, minimum functionality):** reviewers reject apps that feel like a
wrapped website. Open Skies is bundled, offline and native-fullscreen, which helps. Adding a pause menu and
save/resume would strengthen it further. Use only your own branding and assets.

---

## 4. Store listing text (copy, then adjust)

**Name:** Open Skies

**Short description (Google Play, 80 characters):** Conquer a star system. Land on worlds. Beat a rival fleet.

**Subtitle (App Store, 30 characters):** Conquer the Wanderlight system

**Description:**
Claim the Wanderlight system one world at a time. Fly your Kestrel between six very different planets and watch
every landing play out: the deorbit burn, the fire of atmospheric entry, the glide through the clouds and the dusty
touchdown. Befriend the Lumen, a peaceful civilization of glowing towers on an ocean world. Break the forge of the
hostile Vorthak, who are building warships to race you for the stars. Hold orbit to block their claims, shoot down
their raiders, and take four worlds before they do.

- Six worlds: an airless moon, a storm canyon, an ocean planet, an ice moon, a swarm basin and a volcano fortress
- Two civilizations, one friendly and one hostile
- A rival fleet that keeps playing while you are on the ground
- Cinematic landings and takeoffs, realistic spacecraft, no internet needed

**Keywords (App Store):** space,conquest,strategy,adventure,planets,spaceship,sci-fi,landing,offline

**Age rating:** sci-fi violence against creatures and robots, no blood, no online features.

## 5. Updating the game later

1. Change the code, then run `npm run sync`.
2. Android: CI bumps `versionCode` automatically using the run number. Upload the new `.aab`.
3. iOS: CI sets the build number automatically. In Xcode, increase **Build** each time.
   Raise **Version** (1.0 → 1.1) for public updates.

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| Black screen in the app | Run `npm run sync` again; check that `webDir` is `dist/public` |
| Old gameplay in the store build | You forgot `npm run sync` before building |
| Play: "version code already used" | Bump `versionCode`, or let CI do it |
| iOS signing error in CI | The API key needs the Admin role; check that the Team ID and bundle ID match |
| Choppy on older phones | Lower the quality settings in `client/src/game/realism.ts` (`IS_MOBILE` branches) |
