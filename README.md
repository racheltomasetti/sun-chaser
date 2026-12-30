# Sun Chaser (prototype)

Live sun and shade on the Lower East Side. Phone-friendly, no API keys.

## Run it
    npm install
    npm run dev
    npm test

## Deploy
Push to GitHub, then import the repo in Vercel. It detects Vite (build `npm run build`, output `dist`).
Vercel's free Hobby plan is for non-commercial use only.

## Data
- Building outlines and roof heights: NYC Open Data, dataset 5zhs-2jue, loaded in the browser
- Basemap: OpenFreeMap
- Sun position: SunCalc

## Known limits
- Ignores trees, clouds, bridges, terrain and courtyards
- Uses one roof height per building
- Buildings far outside the loaded area cast no shadow
