# Inventory Scanner (PWA)

Free, offline barcode counting that runs from your iPhone's home screen.
Scan, tag by location, adjust counts, export a CSV for Excel.

## Put it on GitHub Pages (no git or server needed)

1. Create a free account at github.com.
2. Click **+** > **New repository**. Name it `inventory-scanner`, set it to **Public**
   (free accounts can only publish Pages from public repos), and click **Create repository**.
   The repo will hold only app code. Your scan data never leaves your phone.
3. On the new repo page click **uploading an existing file**. Drag in the files from
   this folder (the files themselves, not the folder): `index.html`, `app.js`, `style.css`,
   `sw.js`, `manifest.webmanifest`, `icon-192.png`, `icon-512.png`. Click **Commit changes**.
4. Go to **Settings** > **Pages**. Under **Build and deployment**, set Source to
   **Deploy from a branch**, Branch **main**, folder **/ (root)**, then **Save**.
5. Wait 1 to 2 minutes. Your link will be:
   `https://YOUR-USERNAME.github.io/inventory-scanner/`

## Install on the iPhone (once, with internet)

1. Open the link in **Safari** (it must be Safari, not Chrome).
2. Tap **Share** > **Add to Home Screen** > **Add**.
3. Open the app **from the home screen icon**. Tap **Start scanning** and allow camera access.
4. Test: turn on Airplane Mode, close the app, reopen it, and scan something.
   If that works, you are ready for the warehouse.

## Using it

- Type a location, tap **Start scanning**, and hold each barcode in the frame.
  It beeps on each count.
- A barcode has to leave the camera view for about 0.8 seconds before it counts again,
  so holding one item still won't double count. Edit `GAP_MS` in `app.js` to change this.
- Fix counts with + / - or by typing a number. Use **Add a code manually** for damaged labels.
- **Export** opens the share sheet: Save to Files, AirDrop, or Mail. It opens in Excel.
  Barcodes are written as `="0012345"` so Excel keeps leading zeros.
- Always export at the end of a count. The data lives only on that phone until you do.

## Scanning in the dark

- Tap the **Light** button on the camera view to turn the phone flashlight on or off.
  Safari doesn't always allow this. If the light doesn't come on, use a clip-on light, a headlamp,
  or the warehouse's own lighting, and avoid holding the phone in your own shadow.
- Glare from shiny labels can also cause misreads. Tilt the phone slightly if the light is on.

## Updating the app later

Edit the files on GitHub, and change `CACHE_VERSION` in `sw.js` (for example
`inventory-v2`) so phones fetch the new version. Open the app once online to update.

## Notes

- Always open it from the home screen icon. Data in a normal Safari tab can be cleared
  by iOS if you don't use it for a while.
- The scanner library (html5-qrcode 2.3.8) loads from a CDN the first time and is then
  cached for offline use. To self-host it, download that file into this folder, change the
  `<script src>` in `index.html`, and update `LIB` and `CORE` in `sw.js`.
- Browser scanning is a bit slower than a native app and struggles more with tiny or
  damaged barcodes. Good lighting and holding about 15-25 cm away helps a lot.
