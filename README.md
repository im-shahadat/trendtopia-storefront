# React + Vite

This template provides a minimal setup to get React working in Vite with HMR and some ESLint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the ESLint configuration

If you are developing a production application, we recommend using TypeScript with type-aware lint rules enabled. Check out the [TS template](https://github.com/vitejs/vite/tree/main/packages/create-vite/template-react-ts) for information on how to integrate TypeScript and [`typescript-eslint`](https://typescript-eslint.io) in your project.

## Temporarily pause storefront orders

Ordering is paused by default. Set `VITE_ORDERING_PAUSED=false` and rebuild
to reopen checkout. To pause again, remove the override or set it to `true`,
then rebuild. On Vercel, set the variable for the intended environment and
redeploy. The switch does not change the catalog, cart, stock, or prices.


## Mobile WebP product previews

The WordPress catalog keeps `image` as the original and adds `mobile_image`
when it has a smaller, 400 px WebP. The storefront uses that image only below
640 CSS pixels; desktop and Zoom still use the original. If the WebP URL is
missing or fails to load, the grid uses the original.

1. On a **staging copy** of the WordPress backend, update the existing TrendTopia
   Storefront Catalog plugin with `wordpress/trendtopia-storefront-catalog.php`.
   Its PHP image editor (GD or Imagick) must support WebP, and the uploads
   directory must be writable and publicly served.
2. From the WordPress install directory, run `wp trendtopia mobile-webp --limit=5`.
   Check the `mobile_image` field on those rows in `/wp-json/trendtopia/v1/products`:
   the non-empty URLs should return HTTP 200 and `Content-Type: image/webp`.
   Compare fine stencil lines against the originals on a phone. Originals are
   not overwritten. If WebP is not smaller, the original stays in use.
3. Run `wp trendtopia mobile-webp` to process existing published stickers.
   New or changed featured images are generated when they are assigned to a
   sticker. If replacing the file behind the same attachment without assigning
   it again, rerun the backfill. Conversion never runs during a shopper request.
4. Preview the frontend on a narrow phone and on desktop. With cache disabled,
   check WebP vs. original in the Network tab and confirm Zoom opens the original.
   Deploy WordPress and the frontend from staging only after these checks.

## Mobile storefront delivery

Below 640 CSS pixels the initial grid waits for products and layout. Category names can
arrive later. Repeat visits in the same tab can display an earlier design sequence while
checking inventory. Only IDs, names, category labels and image URLs are saved for previews.
The cart stores IDs and requested quantities. Neither store supplies availability or prices.

- Products use a fresh revision with no-store on every mobile read. Visible pages refresh
  every 45 seconds and on return. A 12-second timeout or failure disables purchasing and
  masks stock and prices. Browser suspension can delay timers. The existing paused WhatsApp
  flow does not reserve stock. A server must validate stock before confirming a real order.
- Category names and layout have a 30-second shared TTL and up to 60 seconds of tab reuse.
  On an edge error they use the original anonymous public WordPress routes. WordPress menu
  changes can take another polling interval to appear on an already open page.
- Only the fixed-origin 400w-q80 WebP naming scheme uses the preview function. Its successful
  response allows 7 days in browsers and 30 days on the CDN. Regenerate WebPs after replacing
  source bytes so the source hash and public URL change. Failed previews fall back first to
  the direct WebP, then the original. Zoom and desktop keep using originals.
- Vite fingerprints the mobile assets. The logo is the transparent pink PNG resized to
  426 x 120 and encoded as lossless WebP. The fonts are the Bengali and Latin wght files
  from @fontsource-variable/noto-sans-bengali 5.3.1, restricted to weights 400 through 900
  with fontTools varLib.instancer, retaining shaping tables. See public/fonts/OFL.txt.

Run node --test, npm run lint and npm run build. Plain Vite lacks the serverless handlers.
Use a Vercel preview to check CDN behavior. From two clean browser sessions at the same
edge location, inspect X-Vercel-Cache and Age for identical menu and preview URLs.
Products must keep a changing revision and no-store. Check that stock changes and failures
are reflected while the menu is warm. Do not enable blanket caching for inventory-api.
