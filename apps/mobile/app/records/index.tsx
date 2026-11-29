/**
 * Medical records hub. Uses profile: listRecords, deleteRecord, revokeRecordGrant. Mirrors the web
 * page /account/records: documents with their active shares, stop sharing, delete, and links to
 * upload, share and the access history. Nothing here is cached on the device.
 */
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, View } from 'react-native';

import { ApiError } from '@/api/errors';
import { formatBytes, type MedicalRecord, type RecordShare } from '@/api/recordsTypes';
import { useAuth } from '@/auth/AuthProvider';
import { haptics } from '@/haptics';
import { errorKey, useRemote } from '@/hooks/useRemote';
import { type MessageKey, useI18n } from '@/i18n';
import { useReconnect } from '@/net/online';
import { useApi } from '@/services';
import { useTheme } from '@/theme';
import { AppText, Button, Card, Chip, EmptyState, ErrorState, Loading, Row, Screen } from '@/ui/primitives';
import { SignedOutPrompt } from '@/ui/SignedOutPrompt';

const dateFmt = (iso: string, language: string) =>
  new Intl.DateTimeFormat(language, { dateStyle: 'medium' }).format(new Date(iso));

export default function RecordsScreen() {
  const { t, language } = useI18n();
  const theme = useTheme();
  const api = useApi();
  const auth = useAuth();
  const router = useRouter();
  const signedIn = auth.status === 'signedIn';
  const [busy, setBusy] = useState<string | null>(null);
  const records = useRemote(
    () => (signedIn ? auth.withAuth((tk) => api.records.list(tk)) : Promise.resolve(null)),
    [api, signedIn, auth.withAuth]
  );
  const reload = records.reload;
  useFocusEffect(useCallback(() => reload(), [reload]));
  useReconnect(reload);

  if (!signedIn) return <SignedOutPrompt intro={t('records.lead')} />;

  const fail = (e: unknown) => Alert.alert(t('records.title'), t(e instanceof ApiError ? errorKey(e) : 'error.generic'));

  const stopSharing = (share: RecordShare) => {
    Alert.alert(t('records.revoke'), share.grantee_name, [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('records.revoke'),
        style: 'destructive',
        onPress: async () => {
          setBusy(share.grant_id);
          try {
            await auth.withAuth((tk) => api.records.revoke(tk, share.grant_id));
            haptics.success();
            reload();
          } catch (e) {
            fail(e);
          } finally {
            setBusy(null);
          }
        },
      },
    ]);
  };

  const remove = (record: MedicalRecord) => {
    Alert.alert(t('records.deleteTitle'), t('records.deleteBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('records.delete'),
        style: 'destructive',
        onPress: async () => {
          setBusy(record.id);
          try {
            await auth.withAuth((tk) => api.records.remove(tk, record.id));
            haptics.warning();
            reload();
          } catch (e) {
            fail(e);
          } finally {
            setBusy(null);
          }
        },
      },
    ]);
  };

  const list = records.data?.data ?? [];
  const usage = records.data?.usage;
  const full = usage ? usage.record_count >= usage.max_records || usage.total_bytes >= usage.max_total_bytes : false;

  return (
    <Screen testID="records-screen" onRefresh={reload} refreshing={records.refreshing}>
      <AppText muted>{t('records.lead')}</AppText>
      <AppText variant="small" muted>
        {t('records.privacyLine')}
      </AppText>
      <Row style={{ flexWrap: 'wrap' }}>
        <Button
          label={t('records.upload.title')}
          icon="add-circle-outline"
          onPress={() => router.push('/records/upload')}
          disabled={full}
          testID="records-add"
        />
        {list.length ? (
          <Button kind="secondary" label={t('records.shareRecords')} icon="share-outline" onPress={() => router.push('/records/share')} testID="records-share" />
        ) : null}
      </Row>
      {usage ? (
        <AppText variant="caption" muted testID="records-usage">
          {full
            ? t('records.upload.full')
            : t('records.usage', {
                count: usage.record_count,
                used: formatBytes(usage.total_bytes, language),
                total: formatBytes(usage.max_total_bytes, language),
              })}
        </AppText>
      ) : null}

      {records.loading ? (
        <Loading />
      ) : records.error ? (
        <ErrorState error={records.error} onRetry={reload} />
      ) : !list.length ? (
        <EmptyState message={t('records.empty')} />
      ) : (
        list.map((r) => (
          <Card key={r.id} testID={`record-${r.id}`}>
            <AppText variant="label">{r.title}</AppText>
            <Row style={{ flexWrap: 'wrap' }}>
              <Chip label={t(`records.types.${r.type}` as MessageKey)} />
              <AppText variant="caption" muted>
                {r.document_date ? t('records.dated', { date: dateFmt(r.document_date, language) }) : t('records.uploadedOn', { date: dateFmt(r.created_at, language) })}
                {' · '}
                {formatBytes(r.size_bytes, language)}
              </AppText>
            </Row>
            <View style={{ gap: theme.space(1), marginTop: theme.space(2) }}>
              <AppText variant="small" muted>
                {r.shares.length ? t('records.sharedWith') : t('records.notShared')}
              </AppText>
              {r.shares.map((s) => (
                <Row key={s.grant_id} style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
                  <AppText variant="small" style={{ flexShrink: 1 }}>
                    {s.grantee_name} · {t(`records.purposes.${s.purpose}` as MessageKey)} · {t('records.until', { date: dateFmt(s.expires_at, language) })}
                  </AppText>
                  <Button kind="link" label={t('records.revoke')} onPress={() => stopSharing(s)} busy={busy === s.grant_id} testID={`revoke-${s.grant_id}`} />
                </Row>
              ))}
            </View>
            <Row style={{ justifyContent: 'flex-end', flexWrap: 'wrap' }}>
              <Button
                kind="link"
                label={t('records.share')}
                onPress={() => router.push({ pathname: '/records/share', params: { recordId: r.id } })}
                testID={`share-${r.id}`}
              />
              <Button kind="link" label={t('records.delete')} onPress={() => remove(r)} busy={busy === r.id} testID={`delete-${r.id}`} />
            </Row>
          </Card>
        ))
      )}

      <Button kind="secondary" label={t('records.history')} icon="time-outline" onPress={() => router.push('/records/history')} testID="records-history" />
    </Screen>
  );
}
