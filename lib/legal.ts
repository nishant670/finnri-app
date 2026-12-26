/**
 * The public legal pages, which live on the marketing site rather than in the
 * app.
 *
 * Play's user-generated content policy requires that people accept the terms
 * before they can create content others will see, and a shared split group is
 * exactly that. The welcome screen therefore links to both pages, so accepting
 * is an informed act rather than a claim buried in a policy nobody can reach.
 *
 * Hard-coded rather than derived from `EXPO_PUBLIC_API_URL`, because the API
 * host (`api.finnri.app`) and the site host are different origins and a build
 * pointed at a staging API must still show the real, published terms.
 */
export const TERMS_URL = 'https://finnri.app/terms';
export const PRIVACY_URL = 'https://finnri.app/privacy';
export const REFUNDS_URL = 'https://finnri.app/refunds';
export const SITE_URL = 'https://finnri.app';

/** The staging API that Preview and debug builds use (`eas.json`), and its site. */
const STAGING_API_HOST = 'ez-money-be-staging.up.railway.app';
export const STAGING_SITE_URL = 'https://staging.finnri.app';

/**
 * The site for a link that carries something from the database, such as a pay
 * link's token. That only opens on the site reading the same database, so a
 * build on the staging API shares staging links. Every other build, a
 * misread address included, gets the live site.
 *
 * Not for the pages above or "Visit finnri.app": those are the published site
 * whatever the build. Group invites need nothing here, because the API writes
 * their links.
 */
export const siteUrlForApi = (apiBaseUrl: string) =>
  apiBaseUrl.replace(/^https?:\/\//i, '').split(/[/:?#]/)[0].toLowerCase() === STAGING_API_HOST
    ? STAGING_SITE_URL
    : SITE_URL;
/** The Play listing of the production app, for "Rate Finnri" (P58). */
export const PLAY_LISTING_URL = 'https://play.google.com/store/apps/details?id=com.finnri.app';
export const PLAY_MARKET_URL = 'market://details?id=com.finnri.app';
