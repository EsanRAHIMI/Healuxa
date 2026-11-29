/** Who opened or tried to open the customer's records (profile: listRecordAccessLog), newest first. */
import { useAuth } from '@/auth/AuthProvider';
import { formatDateTime } from '@/format/time';
import { useRemote } from '@/hooks/useRemote';
import { type MessageKey, useI18n } from '@/i18n';
import { useApi } from '@/services';
import { useTheme } from '@/theme';
import { AppText, Card, EmptyState, ErrorState, Loading, Screen } from '@/ui/primitives';
import { SignedOutPrompt } from '@/ui/SignedOutPrompt';

export default function RecordsHistory() {
  const { t, language } = useI18n();
  const theme = useTheme();
  const api = useApi();
  const auth = useAuth();
  const signedIn = auth.status === 'signedIn';
  const log = useRemote(
    () =>
      signedIn
        ? auth.withAuth(async (tk) => {
            const [entries, records] = await Promise.all([api.records.accessLog(tk, 100), api.records.list(tk)]);
            return { entries, titles: new Map(records.data.map((r) => [r.id, r.title])) };
          })
        : Promise.resolve(null),
    [api, signedIn, auth.withAuth]
  );

  if (!signedIn) return <SignedOutPrompt />;
  const entries = log.data?.entries ?? [];

  return (
    <Screen testID="records-history-screen" onRefresh={log.reload} refreshing={log.refreshing}>
      {log.loading ? (
        <Loading />
      ) : log.error ? (
        <ErrorState error={log.error} onRetry={log.reload} />
      ) : !entries.length ? (
        <EmptyState message={t('records.historyEmpty')} />
      ) : (
        entries.map((e) => (
          <Card key={e.id} testID={`access-${e.id}`}>
            <AppText variant="label" style={e.action === 'denied' ? { color: theme.color.danger } : undefined}>
              {t(`records.actions.${e.action}` as MessageKey)} · {log.data?.titles.get(e.record_id) ?? '—'}
            </AppText>
            <AppText variant="small" muted>
              {t(`records.actors.${e.actor.kind}` as MessageKey)}
              {e.organisation?.name ? ` · ${e.organisation.name}` : ''}
              {e.client.agent ? ` · ${t('records.via', { client: e.client.agent })}` : ''}
            </AppText>
            <AppText variant="caption" muted>
              {formatDateTime(e.occurred_at, language)}
            </AppText>
          </Card>
        ))
      )}
    </Screen>
  );
}
