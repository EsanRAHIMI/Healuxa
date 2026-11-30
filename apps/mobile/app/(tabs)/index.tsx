import { Ionicons } from '@expo/vector-icons';
import { type Href, Redirect, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, View } from 'react-native';

import type { Appointment, ConciergeCase } from '@/api/types';
import { useAuth } from '@/auth/AuthProvider';
import { formatDateTime } from '@/format/time';
import { usePublic, useRemote } from '@/hooks/useRemote';
import { type MessageKey, useI18n } from '@/i18n';
import { JourneyHomeCard } from '@/journey/JourneyHomeCard';
import { loadJourneySummary } from '@/journey/load';
import { useReconnect } from '@/net/online';
import { usePrefs } from '@/prefs';
import { useApi } from '@/services';
import { useTheme } from '@/theme';
import { AppText, Button, Card, Chevron, EmptyState, ErrorState, Loading, OfflineBanner, PressableCard, Row, Screen, Section } from '@/ui/primitives';
import { ProviderCard } from '@/ui/ProviderCard';
import { StatusBadge } from '@/ui/StatusBadge';

const UPCOMING = new Set(['held', 'requested', 'confirmed', 'checked_in']);
const CLOSED_CASES = new Set(['completed', 'cancelled']);

type IconName = keyof typeof Ionicons.glyphMap;

/**
 * Home. Signed in, it is the customer dashboard of the web (/account): the journey's next step
 * first, then upcoming visits and open concierge requests, then shortcuts grouped by purpose. Each
 * block loads on its own so one unavailable service never blanks the screen. Uses transformation
 * (getJourneyByUser → getRoadmap + getNextActions), appointment: listAppointments, concierge:
 * listConciergeCases, notification: getUnreadNotificationCount. Signed out, it shows featured
 * practitioners (provider: searchProviders, cached for offline use).
 */
export default function Home() {
  const { t } = useI18n();
  const router = useRouter();
  const api = useApi();
  const auth = useAuth();
  const { prefs } = usePrefs();
  const signedIn = auth.status === 'signedIn';
  const userId = auth.userId;
  const [from] = useState(() => new Date().toISOString());

  const featured = usePublic(
    () => (signedIn ? Promise.resolve({ data: { data: [], page: { limit: 0, has_more: false } }, fromCache: false }) : api.directory.searchProviders({ limit: 3 })),
    [api, signedIn]
  );
  const unread = useRemote(
    () => (signedIn ? auth.withAuth((tk) => api.notifications.unreadCount(tk)) : Promise.resolve(null)),
    [api, signedIn, auth.withAuth]
  );
  const journey = useRemote(
    () => (signedIn && userId ? auth.withAuth((tk) => loadJourneySummary(api, tk, userId)) : Promise.resolve(null)),
    [api, signedIn, userId, auth.withAuth]
  );
  const visits = useRemote(
    () => (signedIn ? auth.withAuth((tk) => api.appointments.list(tk, { from, sort: 'scheduled_at' })) : Promise.resolve(null)),
    [api, signedIn, from, auth.withAuth]
  );
  const cases = useRemote(
    () => (signedIn ? auth.withAuth((tk) => api.concierge.listMine(tk)) : Promise.resolve(null)),
    [api, signedIn, auth.withAuth]
  );

  const { reload: r1 } = featured;
  const { reload: r2 } = unread;
  const { reload: r3 } = journey;
  const { reload: r4 } = visits;
  const { reload: r5 } = cases;
  const refresh = useCallback(() => [r1, r2, r3, r4, r5].forEach((r) => r()), [r1, r2, r3, r4, r5]);
  // Refresh when the tab regains focus (after a booking, the intake form or a new request) and after reconnecting.
  useFocusEffect(refresh);
  useReconnect(refresh);

  if (!prefs.welcomeSeen && auth.status === 'signedOut') return <Redirect href="/welcome" />;

  if (!signedIn) {
    return (
      <Screen testID="home-screen" onRefresh={refresh} refreshing={featured.refreshing}>
        <AppText variant="title">{t('home.greeting')}</AppText>
        <AppText muted>{t('home.intro')}</AppText>
        {featured.fromCache ? <OfflineBanner storedAt={featured.storedAt} /> : null}
        <Section title={t('home.featured')}>
          {featured.loading ? (
            <Loading />
          ) : featured.error && !featured.data ? (
            <ErrorState error={featured.error} onRetry={featured.reload} />
          ) : featured.data?.data.length ? (
            featured.data.data.map((p) => <ProviderCard key={p.id} provider={p} />)
          ) : (
            <EmptyState message={t('directory.empty')} />
          )}
          <Row style={{ justifyContent: 'flex-end' }}>
            <Button kind="link" label={t('home.seeAll')} onPress={() => router.navigate('/directory')} testID="home-see-all" />
          </Row>
        </Section>
        <Button kind="secondary" label={t('home.services')} icon="pricetags-outline" onPress={() => router.push('/services')} />
        <Button kind="secondary" label={t('welcome.signIn')} icon="log-in-outline" onPress={() => router.push('/sign-in')} testID="home-sign-in" />
      </Screen>
    );
  }

  const upcoming = (visits.data?.data ?? []).filter((a) => UPCOMING.has(a.status)).slice(0, 3);
  const open = (cases.data?.data ?? []).filter((c) => !CLOSED_CASES.has(c.status)).slice(0, 3);
  const unreadCount = unread.data?.unread ?? 0;

  return (
    <Screen testID="home-screen" onRefresh={refresh} refreshing={journey.refreshing || visits.refreshing}>
      <AppText variant="title">{t('dash.greeting')}</AppText>
      <View testID="dash-next">
        <JourneyHomeCard summary={journey} />
      </View>

      <Section title={t('dash.upcoming')} testID="dash-visits">
        {visits.loading ? (
          <Loading />
        ) : visits.error ? (
          <ErrorState error={visits.error} onRetry={visits.reload} />
        ) : upcoming.length ? (
          upcoming.map((a) => <VisitRow key={a.id} appointment={a} />)
        ) : (
          <EmptyState message={t('dash.noUpcoming')} action={<Button kind="secondary" label={t('dash.findCare')} onPress={() => router.push('/services')} />} />
        )}
        {upcoming.length ? <Button kind="link" label={t('dash.viewAll')} onPress={() => router.navigate('/bookings')} /> : null}
      </Section>

      <Section title={t('dash.concierge')} testID="dash-cases">
        {cases.loading ? (
          <Loading />
        ) : cases.error ? (
          <ErrorState error={cases.error} onRetry={cases.reload} />
        ) : open.length ? (
          open.map((c) => <CaseRow key={c.id} item={c} />)
        ) : (
          <EmptyState message={t('dash.noCases')} action={<Button kind="secondary" label={t('dash.askConcierge')} onPress={() => router.push('/concierge/new')} />} />
        )}
        {open.length ? <Button kind="link" label={t('dash.viewAll')} onPress={() => router.navigate('/concierge')} /> : null}
      </Section>

      <Section title={t('dash.manage')} testID="dash-manage">
        <Card>
          <AppText variant="caption" muted>
            {t('dash.groupCare')}
          </AppText>
          <Shortcut icon="map-outline" label={t('journey.title' as MessageKey)} href="/journey" testID="dash-journey" />
          <Shortcut icon="document-lock-outline" label={t('dash.records')} href="/records" testID="dash-records" />
          <Shortcut icon="pricetags-outline" label={t('home.services')} href="/services" />
          <Shortcut icon="sparkles-outline" label={t('dash.assistant')} href="/assistant" testID="dash-assistant" />
        </Card>
        <Card>
          <AppText variant="caption" muted>
            {t('dash.groupMessages')}
          </AppText>
          <Shortcut
            icon="notifications-outline"
            label={unreadCount ? `${t('dash.inbox')} · ${t('inbox.unread', { n: unreadCount })}` : t('dash.inbox')}
            href="/notifications"
            testID="home-inbox"
          />
          <Shortcut icon="chatbubbles-outline" label={t('dash.concierge')} href="/concierge" />
        </Card>
      </Section>
    </Screen>
  );
}

function VisitRow({ appointment: a }: { appointment: Appointment }) {
  const { t, language } = useI18n();
  const router = useRouter();
  return (
    <PressableCard
      testID={`dash-visit-${a.id}`}
      accessibilityLabel={`${a.service_name ?? ''} ${formatDateTime(a.scheduled_at, language, a.timezone)}`}
      onPress={() => router.push({ pathname: '/appointments/[id]', params: { id: a.id } })}
    >
      <AppText variant="label">{a.service_name ?? t('tabs.bookings')}</AppText>
      <AppText variant="small" muted>
        {formatDateTime(a.scheduled_at, language, a.timezone)}
      </AppText>
      <StatusBadge kind="appointments" status={a.status} />
    </PressableCard>
  );
}

function CaseRow({ item }: { item: ConciergeCase }) {
  const { t, language } = useI18n();
  const router = useRouter();
  return (
    <PressableCard
      testID={`dash-case-${item.id}`}
      accessibilityLabel={t(`concierge.category.${item.category}` as MessageKey)}
      onPress={() => router.push({ pathname: '/concierge/[id]', params: { id: item.id } })}
    >
      <AppText variant="label">{t(`concierge.category.${item.category}` as MessageKey)}</AppText>
      <AppText variant="small" muted>
        {t('dash.opened', { date: formatDateTime(item.created_at, language) })}
      </AppText>
      <StatusBadge kind="concierge" status={item.status} />
    </PressableCard>
  );
}

function Shortcut({ icon, label, href, testID }: { icon: IconName; label: string; href: Href; testID?: string }) {
  const theme = useTheme();
  const router = useRouter();
  return (
    <Pressable
      testID={testID}
      onPress={() => router.push(href)}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: theme.space(3), minHeight: 48, opacity: pressed ? 0.7 : 1 })}
    >
      <Ionicons name={icon} size={22} color={theme.color.accent} />
      <AppText style={{ flex: 1 }}>{label}</AppText>
      <Chevron />
    </Pressable>
  );
}
