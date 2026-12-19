# EkTap Conductor (Android)

The conductor's fare reader for EkTap, which is tap-to-pay for Nepal's public buses. Passengers tap
an NFC card or sticker when they get on and again when they get off. This app reads the card UID,
charges a fare based on the road distance the bus drove between the two taps (a GPS odometer),
and keeps working with no internet. Taps wait in a local outbox and sync to the backend later.

Kotlin, Jetpack Compose, Material 3. minSdk 26, targetSdk 35, compileSdk 36, JDK 17.

## Requirements

- **JDK 17.** Gradle 8.14 cannot run on JDK 25. Set `JAVA_HOME` to a JDK 17, or set
  Android Studio's Gradle JDK to 17.
- Android SDK with platform 36 and build-tools 35 or later (`ANDROID_HOME` set, or a
  `local.properties` with `sdk.dir=...`).
- A phone with NFC to read real cards. Everything else, including demo drive, works on an emulator.

## Run it

All commands run from this `android/` folder. On Windows use `gradlew.bat` in place of `./gradlew`
(PowerShell: `.\gradlew.bat`).

```bash
./gradlew :app:installDebug
```

Run the unit tests (fare rules, tap processor, odometer, URL guard):

```bash
./gradlew :app:testDebugUnitTest
```

### Connect the phone to a backend on your computer

Start the EkTap backend on port 3000, plug the phone in over USB, then forward the port:

```bash
adb reverse tcp:3000 tcp:3000
```

The phone can now reach your computer at `http://127.0.0.1:3000`, which is the default server
address. To use a server on your LAN instead, open **Advanced** on the sign-in screen and enter it
(for example `http://192.168.1.20:3000`). If the backend mounts its routes under a prefix such as
`/api`, include it: `http://127.0.0.1:3000/api`.

The phone still needs Wi-Fi or mobile data to count as "online": Android only reports a network
that offers internet, and sync waits for one.

### No backend yet? Use the demo server

`demo/mock-server.mjs` is a dependency-free fake backend with two buses, a 10-stop Ring Road
route and demo passengers. It accepts any device code. Start it from the repo root with Node:

```bash
node android/demo/mock-server.mjs
```

Each new NFC card you tap is registered as the next passenger in this order: regular, student,
senior with a low balance, blocked, then not registered. Its data lives in memory, so restarting
the server resets it.

### Sign in

1. **Device code:** `DEMO01`
2. **Your name:** anything
3. **Find buses**, pick the bus, then **Start shift**.

The first sync downloads the fare table, rules, route stops and registered cards. Fares can be
taken only after that first sync succeeds.

### Try it at a desk

Turn on **Demo drive** in the overflow menu. The bus then "drives" along the route's stops at
0.2 km a second, so a 5 km ride takes about 25 seconds. Tap a card to board, wait, and tap it
again to pay.

## Releases

Push a tag such as `v1.0.1` and GitHub Actions
(`.github/workflows/android-release.yml`) runs the tests, builds a signed and minified APK, and
publishes it to GitHub Releases. A tag with a suffix, such as `v1.1.0-beta1`, is published as a
pre-release. The version name comes from the tag. The version code is
`major*10000 + minor*100 + patch`, so `v1.0.1` gives 10001.

```bash
git tag v1.0.1
```
```bash
git push origin v1.0.1
```

### One-time setup: the signing key

Every release must be signed with the same key, or phones refuse to install the update. **Back up
the keystore and its password somewhere safe.** If you lose it, you can never update the
installed app again.

1. Create the key. Run this from `android/`; keytool asks you to choose a password:

   ```bash
   keytool -genkeypair -keystore ektap-release.jks -alias ektap -keyalg RSA -keysize 4096 -validity 10000 -dname "CN=EkTap"
   ```

2. Add the four repository secrets that the workflow reads. Each `gh secret set` command
   prompts you for the value:

   ```bash
   base64 -i ektap-release.jks | gh secret set EKTAP_KEYSTORE_BASE64
   ```
   ```bash
   gh secret set EKTAP_KEYSTORE_PASSWORD
   ```
   ```bash
   gh secret set EKTAP_KEY_ALIAS --body ektap
   ```
   ```bash
   gh secret set EKTAP_KEY_PASSWORD
   ```

   In PowerShell, set the first one with
   `[Convert]::ToBase64String([IO.File]::ReadAllBytes("ektap-release.jks")) | gh secret set EKTAP_KEYSTORE_BASE64`.
   With keytool's default PKCS12 keystore, the key password is the same as the keystore password.

3. To build a signed release on your own machine, copy `.env.example` to `.env` and fill it in.
   Both `.env` and `*.jks` are git-ignored. Then run:

   ```bash
   ./gradlew :app:assembleRelease -PektapVersion=1.0.1
   ```

   Without a key, `assembleRelease` still builds, but the APK is unsigned and cannot be installed.

A release-signed app cannot install over a debug build, and the `v1.0.0` pre-release is a debug
build. Uninstall it before installing the first signed release.

## How it works

| Piece | Where |
| --- | --- |
| Fare slabs, discounts, rounding, tap rules, odometer, nearest stop | `domain/` (pure Kotlin, unit-tested) |
| Room tables: `cards`, `stops`, `open_rides`, `outbox_events`, `meta` | `data/db/` (schema exported to `app/schemas/`) |
| Retrofit API and DTOs | `data/net/` |
| Session (token, device, bus) | `data/SessionStore.kt` (DataStore) |
| All DB, API and sync work | `data/EkTapRepository.kt` |
| WorkManager: a one-off sync after each tap, plus every 15 minutes | `sync/SyncWorker.kt` |
| Fused location and the demo drive | `location/LocationTracker.kt` |
| Foreground service that keeps the odometer running with the screen off | `location/TrackingService.kt` |
| NFC reader mode, on only while the Trip screen is resumed | `nfc/NfcReader.kt` |
| Screens: sign-in, trip, today's earnings | `ui/` |

Money is integer paisa everywhere (Rs 1 = 100 paisa). It is converted to rupees only on screen.

### Fare rules

- The base fare comes from the first slab where `km <= upToKm`, otherwise the last slab. Every
  ride, even 0 km, pays at least the first slab.
- Discounted fare = `((base * (100 - pct) + 5000) / 10000) * 100`: the whole rupee, rounded half up.
- Default slabs: 5 km Rs 20, 10 km Rs 25, 15 km Rs 30, 20 km Rs 35, 25 km Rs 40, 30 km Rs 45 and
  35 km Rs 50. Students get 45% off and seniors 50%. The server's fare table replaces these after
  the first sync.
- Tap-on rejects a card that is unregistered, blocked, would go below the negative limit
  (Rs 50), or has used up its offline rides for the day (4). A tap from the same card within 5
  seconds of its last one is ignored.

### Sync

The app pushes the outbox first (`POST sync/events`), then pulls state
(`GET sync/state?since=…`). A 401 or 403 means an operator revoked the device. The app then
shows a banner and stops syncing. An unknown card tapped while online is looked up with
`GET sync/card/{uid}`, which gives up after 2.5 seconds, so a card registered moments ago still works.

### Cleartext HTTP

Android's `network_security_config` cannot express IP ranges. So the app allows cleartext at the
platform level, and the OkHttp interceptor in `EkTapApi` refuses plain `http://` to every host
except `localhost`, `127.0.0.1` and private LAN addresses (10/8, 172.16/12, 192.168/16). A
production server must use HTTPS.

## Known limits

- The app reads only the card's UID. It does not read or verify any signed data stored on the card.
- Odometer accuracy depends on GPS. Fixes that are less accurate than 50 m, jumps faster than
  144 km/h, and jitter under 10 m are all ignored.
- Fonts come from downloadable Google Fonts: Google Sans Flex, falling back to Roboto Flex. A
  phone without Google Play services, or offline on its first launch, shows the system font.
