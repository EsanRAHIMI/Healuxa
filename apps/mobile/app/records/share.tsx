/**
 * Share records with a practitioner or clinic from the customer's bookings, until an expiry
 * (profile: createRecordGrant). Same choices as the web dialog: documents, recipient, reason and
 * 7/30/90/180 days (30 by default). Sharing can be stopped at any time from the records list.
 */
import { randomUUID } from 'expo-crypto';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { View } from 'react-native';

import { ApiError } from '@/api/errors';
import { DEFAULT_EXPIRY_DAYS, EXPIRY_CHOICES, GRANT_PURPOSES, type GrantPurpose } from '@/api/recordsTypes';
import { useAuth } from '@/auth/AuthProvider';
import { haptics } from '@/haptics';
import { errorKey, useRemote } from '@/hooks/useRemote';
import { type MessageKey, useI18n } from '@/i18n';
import { type Grantee, loadCareTeam } from '@/records/careTeam';
import { useApi } from '@/services';
import { useTheme } from '@/theme';
import { AppText, Button, Chip, EmptyState, ErrorState, Loading, Row, Screen, Section } from '@/ui/primitives';
import { SignedOutPrompt } from '@/ui/SignedOutPrompt';

export default function ShareRecords() {
  const { t } = useI18n();
  const theme = useTheme();
  const api = useApi();
  const auth = useAuth();
  const router = useRouter();
  const { recordId } = useLocalSearchParams<{ recordId?: string }>();
  const signedIn = auth.status === 'signedIn';
  const [selected, setSelected] = useState<Set<string>>(() => new Set(recordId ? [recordId] : []));
  const [grantee, setGrantee] = useState<Grantee | null>(null);
  const [purpose, setPurpose] = useState<GrantPurpose>('consultation');
  const [days, setDays] = useState<number>(DEFAULT_EXPIRY_DAYS);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const key = useRef(randomUUID());

  const data = useRemote(
    () =>
      signedIn
        ? auth.withAuth(async (tk) => {
            const [records, team] = await Promise.all([api.records.list(tk), loadCareTeam(api, tk)]);
            return { records: records.data, team };
          })
        : Promise.resolve(null),
    [api, signedIn, auth.withAuth]
  );

  if (!signedIn) return <SignedOutPrompt intro={t('records.lead')} />;
  if (data.loading) return <Loading />;
  if (data.error || !data.data) return <Screen>{data.error ? <ErrorState error={data.error} onRetry={data.reload} /> : null}</Screen>;

  const { records, team } = data.data;
  if (!records.length) {
    return (
      <Screen>
        <EmptyState message={t('records.noRecordsToShare')} action={<Button label={t('records.goToRecords')} onPress={() => router.back()} />} />
      </Screen>
    );
  }

  const toggle = (id: string) => {
    haptics.tap();
    setSelected((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const submit = async () => {
    if (!selected.size) return setError(t('records.pickRecord'));
    if (!grantee) return setError(t('records.pickGrantee'));
    setBusy(true);
    setError(null);
    try {
      await auth.withAuth((tk) =>
        api.records.share(
          tk,
          {
            grantee_type: grantee.type,
            grantee_id: grantee.id,
            record_ids: [...selected],
            purpose,
            expires_in_days: days,
            ...(grantee.appointmentId ? { appointment_id: grantee.appointmentId } : {}),
          },
          key.current
        )
      );
      haptics.success();
      router.back();
    } catch (e) {
      haptics.warning();
      setError(t(e instanceof ApiError ? errorKey(e) : 'error.generic'));
      key.current = randomUUID();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen testID="records-share-screen">
      <Section title={t('records.shareRecordsLabel')}>
        <Row style={{ flexWrap: 'wrap', gap: theme.space(2) }}>
          {records.map((r) => (
            <Chip key={r.id} label={r.title} selected={selected.has(r.id)} onPress={() => toggle(r.id)} testID={`share-record-${r.id}`} />
          ))}
        </Row>
      </Section>
      <Section title={t('records.shareWith')}>
        <AppText variant="small" muted>
          {t('records.careTeam')}
        </AppText>
        {team.length ? (
          <View style={{ gap: theme.space(2) }}>
            {team.map((g) => (
              <Chip
                key={`${g.type}-${g.id}`}
                label={`${g.name} · ${t(g.type === 'provider' ? 'records.kindProvider' : 'records.kindFacility')}`}
                selected={grantee?.id === g.id && grantee.type === g.type}
                onPress={() => {
                  haptics.tap();
                  setGrantee(g);
                }}
                testID={`share-grantee-${g.id}`}
              />
            ))}
          </View>
        ) : (
          <AppText muted testID="share-no-team">
            {t('records.noCareTeamShort')}
          </AppText>
        )}
      </Section>
      <Section title={t('records.purpose')}>
        <Row style={{ flexWrap: 'wrap', gap: theme.space(2) }}>
          {GRANT_PURPOSES.map((p) => (
            <Chip key={p} label={t(`records.purposes.${p}` as MessageKey)} selected={purpose === p} onPress={() => setPurpose(p)} />
          ))}
        </Row>
      </Section>
      <Section title={t('records.expiry')}>
        <Row style={{ flexWrap: 'wrap', gap: theme.space(2) }}>
          {EXPIRY_CHOICES.map((d) => (
            <Chip key={d} label={t('records.expiryDays', { days: d })} selected={days === d} onPress={() => setDays(d)} testID={`share-days-${d}`} />
          ))}
        </Row>
      </Section>
      {error ? (
        <AppText accessibilityRole="alert" style={{ color: theme.color.danger }} testID="share-error">
          {error}
        </AppText>
      ) : null}
      <Button
        label={busy ? t('records.sharing') : t('records.shareSubmit')}
        onPress={submit}
        busy={busy}
        disabled={!team.length}
        testID="share-submit"
      />
    </Screen>
  );
}
