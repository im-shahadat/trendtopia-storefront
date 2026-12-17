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
