/**
 * Expo Router hook for every URL the OS hands to the app (universal links, App Links, the
 * healuxa:// scheme and push taps). Web URLs carry a locale prefix and campaign parameters; this
 * rewrites them to app routes. Under the UIKit scene life cycle the URL arrives through the scene
 * delegate, which Expo forwards here as well.
 */
import { config } from '@/config';
import { resolveLink } from '@/linking/resolve';

export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  try {
    return resolveLink(path, config.linkDomain).path;
  } catch {
    return '/';
  }
}
