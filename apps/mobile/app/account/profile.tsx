import { Redirect } from 'expo-router';
import { useState } from 'react';
import { Alert } from 'react-native';

import { ApiError } from '@/api/errors';
import { useAuth } from '@/auth/AuthProvider';
import { errorKey, useRemote } from '@/hooks/useRemote';
import { useI18n } from '@/i18n';
import { useApi } from '@/services';
import type { Account } from '@/api/types';
import { AppText, Button, Card, ErrorState, Loading, Screen, TextField } from '@/ui/primitives';

const PHONE_RE = /^\+?[0-9 ()-]{6,32}$/;

/** My profile. Uses identity: authGetMe, authUpdateMe (name and phone; the sign-in e-mail is read-only). */
export default function Profile() {
  const { t } = useI18n();
  const api = useApi();
  const auth = useAuth();
  const me = useRemote(() => auth.withAuth((token) => api.identity.getMe(token)), [api, auth.withAuth]);

  if (auth.status !== 'signedIn') return <Redirect href="/account" />;

  return (
    <Screen testID="profile-screen" onRefresh={me.reload} refreshing={me.refreshing}>
      {me.loading ? (
        <Loading />
      ) : me.error ? (
        <ErrorState error={me.error} onRetry={me.reload} />
      ) : me.data ? (
        <>
          <Card testID="profile-account">
            <AppText variant="caption" muted>
              {t('profile.accountNumber')}
            </AppText>
            <AppText variant="label" selectable testID="profile-account-number">
              {me.data.account_number ?? '—'}
            </AppText>
            <AppText variant="caption" muted>
              {t('profile.email')}
            </AppText>
            <AppText selectable testID="profile-email">
              {me.data.email ?? auth.session?.identifier ?? '—'}
            </AppText>
            <AppText variant="caption" muted>
              {t('profile.emailHint')}
            </AppText>
          </Card>
          <DetailsForm key={`${me.data.full_name}|${me.data.phone}`} account={me.data} onSaved={me.reload} />
        </>
      ) : null}
    </Screen>
  );
}

/** Editable name and phone; remounted (key) when the saved values change, so it starts from them. */
function DetailsForm({ account, onSaved }: { account: Account; onSaved: () => void }) {
  const { t } = useI18n();
  const api = useApi();
  const auth = useAuth();
  const [fullName, setFullName] = useState(account.full_name ?? '');
  const [phone, setPhone] = useState(account.phone ?? '');
  const [phoneError, setPhoneError] = useState<string | undefined>();
  const [saving, setSaving] = useState(false);

  const save = async () => {
    const cleanPhone = phone.trim();
    if (cleanPhone && !PHONE_RE.test(cleanPhone)) {
      setPhoneError(t('profile.phoneInvalid'));
      return;
    }
    setPhoneError(undefined);
    setSaving(true);
    try {
      await auth.withAuth((token) => api.identity.updateMe(token, { full_name: fullName.trim(), phone: cleanPhone }));
      Alert.alert(t('profile.title'), t('profile.saved'));
      onSaved();
    } catch (e) {
      Alert.alert(t('profile.title'), t(errorKey(e instanceof ApiError ? e : new ApiError({ status: 0, code: 'unknown' }))));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <TextField
        label={t('profile.fullName')}
        value={fullName}
        onChangeText={setFullName}
        autoComplete="name"
        textContentType="name"
        maxLength={120}
        testID="profile-full-name"
      />
      <TextField
        label={t('profile.phone')}
        value={phone}
        onChangeText={setPhone}
        hint={t('profile.phoneHint')}
        error={phoneError}
        keyboardType="phone-pad"
        autoComplete="tel"
        textContentType="telephoneNumber"
        maxLength={32}
        testID="profile-phone"
      />
      <Button label={t('profile.save')} onPress={save} busy={saving} testID="profile-save" />
    </Card>
  );
}
