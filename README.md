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
- `src/main.js` map, date controls and tapping

## Data
- Building outlines and roof heights: NYC Open Data, dataset 5zhs-2jue
- Shoreline: NYC Open Data, dataset gthc-hcne
- Basemap: OpenFreeMap
- Sun position: SunCalc

## Known limits
- Ignores trees, clouds, bridges, hills and courtyards
- Uses one roof height per building
- Buildings outside Manhattan cast no shadow into it
