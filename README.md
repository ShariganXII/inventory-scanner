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

## Photo mode (best for small serial numbers)

Tap **📷 Photo**, take a picture of the barcode with the phone's normal camera (use its flash
if needed), and the app decodes it. A still photo has far more detail than live video, so it
reads small, dense labels like instrument serial numbers much better. You can check or edit the
result before adding it. To read a photo you already took, open **Add a code manually** and tap
**Read a barcode from a saved photo**.

Tips for serial labels: fill most of the frame with the barcode, keep it flat and sharp, avoid
glare (tilt slightly), and photograph the barcode itself, not only the printed number.
A printed serial number with no barcode can't be read by a barcode scanner, so type it in manually.

## Scanning in the dark

- Tap the **Light** button on the camera view to turn the phone flashlight on or off.
  Safari doesn't always allow this. If the light doesn't come on, use a clip-on light, a headlamp,
  or the warehouse's own lighting, and avoid holding the phone in your own shadow.
- Glare from shiny labels can also cause misreads. Tilt the phone slightly if the light is on.

## If scans are slow or missed

- Hold the phone 15-25 cm away, steady, with the barcode flat and filling most of the box.
  Too close and the camera can't focus; too far and the bars blur together.
- The camera size shows under the viewfinder (for example `camera 1280x720`). If it shows a
  small size like 640x480, the phone ignored the sharper-image request.
- Edit `FORMAT_NAMES` at the top of `app.js` to list only the barcode types you use.
- Browsers on iPhone have no built-in barcode decoder, so the app uses a JavaScript one,
  which is pickier than a native scanner. For heavy use, a Bluetooth scanner is the most reliable.

## Reading the printed serial number (text reader)

Small serial-number barcodes are often too fine to decode, but the same number is printed beside them.

1. Take a photo with **📷 Photo**. If no barcode is found, tap **Read printed text**.
2. The app reads the text on the label and shows the serial-looking lines. Tap the right one.
3. **Check it character by character** (0 vs O, 1 vs I, 5 vs S, 8 vs B), edit if needed, then **Add to count**.

The first use downloads about 15 MB (needs internet). To have it ready offline, open
**Add a code manually** > **Download text reader for offline use** while online, then test it in
Airplane Mode. If it won't run offline on your phone, the iPhone's built-in reader works with no
download: press and hold any text box in the app and choose **Scan Text** (iOS 15 or later).

## CSV export columns

`Quantity, Code, SKU, UPC, LOCATION`

- **Code** is the value that was scanned, typed or read from a photo.
- **UPC** is filled for retail barcodes (UPC-A, UPC-E, EAN-13, EAN-8). Typed or text-reader entries
  count as a UPC when they are only digits and 8, 12 or 13 long.
- **SKU** is filled for every other code type (Code 128, Code 39, QR and so on).
- Whichever of SKU or UPC doesn't apply to an item shows **N/A**.
- To change the rule, edit `UPC_FORMATS` and `isUpc` in `app.js`.

## Updating the app later

1. Edit the files on GitHub.
2. Bump the version in **both** places so phones notice: `APP_VERSION` (and `APP_BUILT`)
   in `app.js`, and `CACHE_VERSION` in `sw.js` (`'inventory-' + APP_VERSION`, e.g. `inventory-1.7.0`).
3. Wait 1 to 2 minutes for GitHub Pages to rebuild (see the **Actions** tab on the repo for a green check).
4. On the phone, open the app online and tap the version label under the title.
   It says "update ready, tap to reload" (or reloads on its own), and the label then shows the new version.

## Checking which version you have

The version and build date are shown under the title (for example `v1.6.0 · 2026-12-06`).
Tap it to check for updates. "no newer version found" means the site isn't serving a newer
one yet, so the push may still be deploying.

## Notes

- Always open it from the home screen icon. Data in a normal Safari tab can be cleared
  by iOS if you don't use it for a while.
- The scanner library (html5-qrcode 2.3.8) loads from a CDN the first time and is then
  cached for offline use. To self-host it, download that file into this folder, change the
  `<script src>` in `index.html`, and update `LIB` and `CORE` in `sw.js`.
- Browser scanning is a bit slower than a native app and struggles more with tiny or
  damaged barcodes. Good lighting and holding about 15-25 cm away helps a lot.
