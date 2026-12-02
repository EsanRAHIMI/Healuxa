import { NotFoundError, unwrap, type Provider } from "@healuxa/api-client";
import { formatDate, formatList, languageName } from "@healuxa/i18n";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";

import { CheckIcon } from "@/components/domain/badges";
import { specialtyLabel } from "@/components/domain/cards";
import { Badge, ButtonLink, Card, EmptyState } from "@/components/ui/primitives";
import { anonymousApi, publicApi, userApi } from "@/lib/api";
import { getSession } from "@/lib/auth/session";
import { getT, resolveLocale } from "@/lib/i18n";
import { SOCIAL_LABELS, SOCIAL_NETWORKS, avatarSrc, profilePath, socialUrl, type SocialNetwork } from "@/lib/profile";
import { pageMetadata } from "@/lib/seo";

type Props = { params: Promise<{ locale: string; username: string }> };

const safeName = (raw: string) => {
  const name = decodeURIComponent(raw).replace(/^@/, "").toLowerCase();
  return /^[a-z0-9._]{3,30}$/.test(name) ? name : null;
};

// Not cached: switching a profile to private must hide it at once.
const loadProfile = cache(async (username: string) => {
  try {
    return await unwrap((await anonymousApi()).identity.GET("/people/{username}", { params: { path: { username } } }));
  } catch (error) {
    if (error instanceof NotFoundError) return null;
    throw error;
  }
});

const loadProvider = cache(async (userId: string): Promise<Provider | null> => {
  try {
    return await unwrap(publicApi().provider.GET("/providers/by-user", { params: { query: { user_id: userId } } }));
  } catch {
    return null;
  }
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = await resolveLocale(params);
  const t = getT(locale);
  const name = safeName((await params).username);
  const profile = name ? await loadProfile(name).catch(() => null) : null;
  if (!profile) return { title: t("errors.notFoundTitle"), robots: { index: false, follow: false } };
  return pageMetadata(locale, `/@${profile.username}`, {
    title: `${profile.display_name} (@${profile.username})`,
    description: profile.bio?.slice(0, 160) || t("people.metaDescription", { name: profile.display_name }),
  });
}

export default async function PublicProfilePage({ params }: Props) {
  const locale = await resolveLocale(params);
  const t = getT(locale);
  const name = safeName((await params).username);
  if (!name) notFound();
  const profile = await loadProfile(name);

  if (!profile) {
    // Private or unknown look the same to visitors; the owner sees how to publish their page.
    const session = await getSession();
    const me = session ? await unwrap((await userApi()).identity.GET("/auth/me")).catch(() => null) : null;
    if (me?.username !== name) notFound();
    return (
      <div className="hx-container py-12">
        <EmptyState
          title={t("people.privateTitle")}
          body={t("people.privateLead")}
          action={<ButtonLink href={`/${locale}/account/profile`}>{t("people.editProfile")}</ButtonLink>}
        />
      </div>
    );
  }

  const provider = await loadProvider(profile.user_id);
  const avatar = avatarSrc(profile.avatar_key);
  const links = SOCIAL_NETWORKS.flatMap((k) => {
    const handle = (profile.social_links as Partial<Record<SocialNetwork, string>>)[k];
    return handle ? [{ k, handle, href: socialUrl(k, handle) }] : [];
  });
  const isProviderType = profile.account_type !== "user" || !!provider;
  const session = await getSession();
  const isOwner = session?.userId === profile.user_id;

  return (
    <div className="hx-container py-12" data-testid="public-profile-page">
      <Card className="mx-auto max-w-3xl">
        <div className="flex flex-col items-center gap-6 text-center sm:flex-row sm:items-start sm:text-start">
          {avatar ? (
            // eslint-disable-next-line @next/next/no-img-element -- same-origin avatar, already square
            <img src={avatar} alt="" width={128} height={128} className="size-32 shrink-0 rounded-full object-cover ring-4 ring-border" />
          ) : (
            <span aria-hidden="true" className="flex size-32 shrink-0 items-center justify-center rounded-full bg-surface-muted text-4xl font-semibold text-text-muted ring-4 ring-border">
              {profile.display_name.trim()[0]?.toUpperCase() ?? "?"}
            </span>
          )}
          <div className="min-w-0 flex-1">
            <h1 className="text-3xl" dir="auto" data-testid="public-profile-name">
              {profile.display_name}
            </h1>
            <p className="mt-1 text-text-muted" dir="ltr">
              @{profile.username}
            </p>
            <div className="mt-3 flex flex-wrap justify-center gap-2 sm:justify-start">
              {isProviderType ? (
                <Badge tone="primary">{provider ? t(`enums.providerType.${provider.type}`) : t(`people.type_${profile.account_type}`)}</Badge>
              ) : null}
              {provider?.verification_status === "verified" ? (
                <Badge tone="success">
                  <CheckIcon /> {t("people.verified")}
                </Badge>
              ) : null}
              {profile.city ? <Badge dir="auto">{profile.city}</Badge> : null}
            </div>
            {isOwner ? (
              <p className="mt-4">
                <Link href={`/${locale}/account/profile`} className="text-sm">
                  {t("people.editProfile")}
                </Link>
              </p>
            ) : null}
          </div>
        </div>

        {profile.bio ? <p className="mt-8 whitespace-pre-line text-lg leading-relaxed" dir="auto">
            {profile.bio}
          </p> : null}

        <dl className="mt-8 grid gap-4 border-t border-border pt-6 sm:grid-cols-2">
          {profile.languages.length ? (
            <div>
              <dt className="text-sm text-text-muted">{t("people.languages")}</dt>
              <dd>{formatList(profile.languages.map((l) => languageName(l, locale)), locale)}</dd>
            </div>
          ) : null}
          <div>
            <dt className="text-sm text-text-muted">{t("people.memberSince")}</dt>
            <dd>{formatDate(profile.member_since, locale, { year: "numeric", month: "long" })}</dd>
          </div>
          {profile.website ? (
            <div className="sm:col-span-2">
              <dt className="text-sm text-text-muted">{t("people.website")}</dt>
              <dd dir="ltr" className="break-all">
                <a href={profile.website} rel="nofollow noopener noreferrer ugc" target="_blank">
                  {profile.website.replace(/^https?:\/\//, "").replace(/\/$/, "")}
                </a>
              </dd>
            </div>
          ) : null}
        </dl>

        {links.length ? (
          <ul className="mt-6 flex flex-wrap gap-2" aria-label={t("people.social")}>
            {links.map(({ k, handle, href }) => (
              <li key={k}>
                <a href={href} rel="nofollow noopener noreferrer ugc" target="_blank" className="inline-flex items-center gap-2 rounded-full border border-border px-3 py-1.5 text-sm hover:bg-surface-muted">
                  <span className="font-medium">{SOCIAL_LABELS[k]}</span>
                  <span className="text-text-muted" dir="ltr">
                    @{handle}
                  </span>
                </a>
              </li>
            ))}
          </ul>
        ) : null}
      </Card>

      {provider ? (
        <Card className="mx-auto mt-6 max-w-3xl" data-testid="public-profile-provider">
          <h2 className="text-xl">{t("people.practiceTitle")}</h2>
          <p className="mt-1 font-medium">{provider.display_name}</p>
          {provider.title ? <p className="text-text-muted">{provider.title}</p> : null}
          {provider.specialties.length ? (
            <div className="mt-3 flex flex-wrap gap-2">
              {provider.specialties.map((s) => (
                <Badge key={s} tone="accent">
                  {specialtyLabel(s)}
                </Badge>
              ))}
            </div>
          ) : null}
          <div className="mt-5 flex flex-wrap gap-3">
            <ButtonLink href={`/${locale}/providers/${provider.id}`}>{t("people.viewServices")}</ButtonLink>
          </div>
        </Card>
      ) : null}

      <p className="mx-auto mt-6 max-w-3xl text-center text-xs text-text-muted">
        <Link href={profilePath(locale, profile.username)} dir="ltr">
          healuxa.ae/@{profile.username}
        </Link>
      </p>
    </div>
  );
}
