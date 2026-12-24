// The free web preview of the phone app (.github/workflows/app-preview.yml): sample data only,
// no real sign-in, no purchase, no call to the production API. Inlined at build time; a store
// build never sets it.
export const PREVIEW = process.env.EXPO_PUBLIC_APM_PREVIEW === '1';

export const PREVIEW_COPY = {
  purchases: 'Purchases are switched off in this preview. In the phone app, plans are bought through the App Store or Google Play.',
  samplePlan: 'Continue with a sample plan',
  skip: 'Preview only · Decide later, show me Today',
  skipNote: 'Preview only. In the phone app there is no skip here: Day 1 starts with a plan.',
  notifications: 'Notifications are switched off in this preview. In the phone app, this is where your phone asks once.',
  signIn: 'Preview: no real sign-in. Any email and any 6 digits work, and nothing is sent.',
  sampleCall: 'Preview: a silent sample call. Nothing connects and no minutes are used. In the phone app you hear your coach.',
} as const;

/**
 * A walk stores 'web' here to see the WEBSITE build of the preview (the web plan page, /join), which the
 * phone build sends home. Read in preview builds only (src/billing/purchases.ts); written by the flow files
 * (scripts/preview/join-walk.mjs). The website build holds no checkout address here.
 */
export const PREVIEW_BUILD_KEY = 'apm.preview.build.v1';

/** The sample server's live-call token: the call view runs the silent sample call for it, never a vendor. */
export const PREVIEW_CALL_TOKEN = 'preview-sample-call-no-vendor';

/**
 * The gate build's dead network (her go, 10 Dec 2026): this code makes the preview's Verify wait on a call that
 * never answers, through the app's real timed fetch, so the Device gate proves the screen gives up with a retry
 * sentence instead of sitting on "Checking…". Preview builds only; a store build never reads it.
 */
export const PREVIEW_DEAD_NETWORK_CODE = '000000';

/**
 * The store-screen capture stores '1' here before the app loads (scripts/store-shots/capture.mjs): the sample
 * rows then carry no "(sample)" mark and the silent call no preview line, so a store picture is an untouched
 * capture of the app's own screen. Preview builds only, read once; a store build never reads it.
 */
export const PREVIEW_SHOTS_KEY = 'apm.preview.shots.v1';
function storeShots(): boolean {
  try { return typeof localStorage !== 'undefined' && localStorage.getItem(PREVIEW_SHOTS_KEY) === '1'; } catch { return false; }
}
export const STORE_SHOTS = PREVIEW && storeShots();
/** What follows a sample row's name. */
export const SAMPLE_MARK = STORE_SHOTS ? '' : ' (sample)';
/** The sample calendar's name. */
export const SAMPLE_CALENDAR = STORE_SHOTS ? 'Calendar' : 'Sample calendar';
