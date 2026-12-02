/** Shared rules for member profiles (mirrors identity-service domain/username.py). */

export const PROFILE_LANGUAGES = ["en", "ar", "fa", "ru", "fr", "de", "es", "tr", "hi", "ur", "zh"] as const;
export const SOCIAL_NETWORKS = ["instagram", "linkedin", "x", "facebook", "youtube", "tiktok", "telegram"] as const;
export type SocialNetwork = (typeof SOCIAL_NETWORKS)[number];

const USERNAME_RE = /^[a-z0-9](?:[a-z0-9_]|\.(?!\.))*[a-z0-9_]$/;

export function isValidUsername(value: string): boolean {
  return value.length >= 3 && value.length <= 30 && USERNAME_RE.test(value);
}

/** Path of a member's public page (the proxy maps /{locale}/@name to /{locale}/people/name). */
export function profilePath(locale: string, username: string): string {
  return `/${locale}/@${username}`;
}

export function avatarSrc(key: string | null | undefined): string | null {
  return key && /^[0-9a-f]{32}$/.test(key) ? `/api/avatars/${key}` : null;
}

/** Profile URL for a handle stored without @. */
export function socialUrl(network: SocialNetwork, handle: string): string {
  const h = encodeURIComponent(handle);
  switch (network) {
    case "instagram":
      return `https://www.instagram.com/${h}`;
    case "linkedin":
      return `https://www.linkedin.com/in/${h}`;
    case "x":
      return `https://x.com/${h}`;
    case "facebook":
      return `https://www.facebook.com/${h}`;
    case "youtube":
      return `https://www.youtube.com/@${h}`;
    case "tiktok":
      return `https://www.tiktok.com/@${h}`;
    case "telegram":
      return `https://t.me/${h}`;
  }
}

export const SOCIAL_LABELS: Record<SocialNetwork, string> = {
  instagram: "Instagram",
  linkedin: "LinkedIn",
  x: "X",
  facebook: "Facebook",
  youtube: "YouTube",
  tiktok: "TikTok",
  telegram: "Telegram",
};
