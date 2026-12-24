#!/usr/bin/env bash
# Builds the Expo web app against the production API and deploys it, with /terms and /privacy,
# as static assets on the Worker "aplayermode-app" (apps/mobile/wrangler.web.jsonc,
# https://app.aplayermode.com).
# The page is installable ("Add to Home Screen"): manifest, icons, display standalone.
#   scripts/deploy-web-production.sh
set -Eeuo pipefail
cd "$(dirname "$0")/../apps/mobile"
export EXPO_PUBLIC_APM_API_URL="https://api.aplayermode.com"
export EXPO_PUBLIC_SUPABASE_URL="https://klzbnchgoqmnwsgolwoe.supabase.co"
export EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY="$(node -e "const s=require('fs').readFileSync('../../services/api/wrangler.jsonc','utf8');process.stdout.write(s.match(/\"SUPABASE_PUBLISHABLE_KEY\": \"(sb_publishable_[^\"]+)\"/)[1])")"
export EXPO_PUBLIC_TERMS_URL="https://app.aplayermode.com/terms"
export EXPO_PUBLIC_PRIVACY_POLICY_URL="https://app.aplayermode.com/privacy"
export EXPO_PUBLIC_APM_DISTRIBUTION="web"
# Card payments (RevenueCat Web Billing, docs/33 §9): the Web Purchase Links are public URLs in
# apps/mobile/web-billing.json (an environment variable of the same name overrides); empty = the
# app shows "Card payments open shortly".
eval "$(node scripts/web-billing-env.mjs)"
# Checkout health BEFORE building: every web-sold tier has its Web Purchase Link, the link answers 200, and (with a
# RevenueCat key in this shell, e.g. via boss-os `npm run -s vault:run --`) the products sit in their offering.
node ../../scripts/checkout-health.mjs || { echo "NAMED STOP [CHECKOUT_NOT_CONFIGURED] a web tier cannot open its card checkout (reasons above); nothing was deployed"; exit 1; }
rm -rf dist
npx expo export --platform web --output-dir dist --clear >/dev/null
grep -rqF "$EXPO_PUBLIC_APM_API_URL" dist/_expo/static/js/web/ || { echo "the API URL is not in the bundle (env not inlined)"; exit 1; }
# Expo's single-page export has no PWA tags: add the manifest, theme colour and iOS home-screen tags.
node scripts/pwa-head.mjs dist/index.html
# Description, canonical, Open Graph and Twitter tags (per-route noindex is runtime: src/web/robots.ts).
node scripts/seo-head.mjs dist/index.html
grep -qF 'rel="canonical" href="https://app.aplayermode.com/"' dist/index.html || { echo "seo-head tags missing from dist/index.html"; exit 1; }
for f in terms/index.html privacy/index.html delete-account/index.html privacy/consumer-health/index.html manifest.webmanifest icons/icon-512.png legal.css fonts/Outfit_600SemiBold.ttf fonts/NunitoSans_400Regular.ttf fonts/NunitoSans_700Bold.ttf; do test -s "dist/$f" || { echo "missing dist/$f"; exit 1; }; done
npx wrangler deploy --config wrangler.web.jsonc
# Checkout health AFTER the deploy: the LIVE bundle must contain each Web Purchase Link (a deploy built without one
# shows "Card payments open shortly"). Retried a few times while the new version propagates.
node ../../scripts/checkout-health.mjs --bundle https://app.aplayermode.com || { echo "NAMED STOP [CHECKOUT_NOT_CONFIGURED] the deployed web app cannot open a card checkout for the tiers above; fix it and redeploy"; exit 1; }
