# Sun Chaser (prototype)

Live sun and shade across Manhattan. Phone-friendly, no API keys.

## Run it
    npm install
    npm run dev
    npm test

The first run downloads the building data (about a minute). Refresh it with `npm run data -- --force`.

## Deploy
Push to GitHub with the repo connected in Vercel, or run `npx vercel --prod`.
Each deploy downloads fresh city data during the build.
Vercel's free Hobby plan is for non-commercial use only.

## How it fits together
- `scripts/fetch-data.mjs` downloads city data into `public/data` (not committed)
- `src/sun.js` sun position and shade math
- `src/light.js` draws sun and shade on the graphics chip
- `src/dial.js` the 24-hour dial
- `src/sheet.js` the panel you can drag up and down
- `src/main.js` map, day buttons, location and tapping

## Location
The location button asks for permission on the first tap. Only the fact that someone said yes is saved
(in their browser). Their position is never saved or sent to a server. It needs HTTPS, which Vercel provides.

## Data
- Building outlines and roof heights: NYC Open Data, dataset 5zhs-2jue
- Shoreline: NYC Open Data, dataset gthc-hcne
- Basemap: OpenFreeMap
- Sun position: SunCalc

## Known limits
- Ignores trees, clouds, bridges, hills and courtyards
- Uses one roof height per building
- Buildings outside Manhattan cast no shadow into it
