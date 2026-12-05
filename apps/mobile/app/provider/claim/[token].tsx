/**
 * Claim link (/provider/claim/<token>, e-mailed by Healuxa staff): an invited doctor takes over an
 * existing profile, or takes over one someone else created for them. provider: previewProviderClaim, then
 * acceptProviderClaim as the signed-in account, which must use the invited e-mail and have verified it
 * (identity: authEmailVerification sends the link). The profile is then managed in the provider portal.
 */
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert } from 'react-native';

import { ApiError } from '@/api/errors';
import { useAuth } from '@/auth/AuthProvider';
import { errorKey, useRemote } from '@/hooks/useRemote';
import { type MessageKey, useI18n } from '@/i18n';
import { useApi } from '@/services';
import { useTheme } from '@/theme';
import { AppText, Button, Card, ErrorState, Loading, Screen } from '@/ui/primitives';
import { SignedOutPrompt } from '@/ui/SignedOutPrompt';

const TOKEN = /^[A-Za-z0-9_-]{20,128}$/;

export default function ClaimProfile() {
  const { t, language } = useI18n();
  const theme = useTheme();
  const auth = useAuth();
  const api = useApi();
  const router = useRouter();
  const { token: raw } = useLocalSearchParams<{ token: string }>();
  const token = typeof raw === 'string' && TOKEN.test(raw) ? raw : '';
  const signedIn = auth.status === 'signedIn';
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  const [unverified, setUnverified] = useState(false);
  const [verifySent, setVerifySent] = useState(false);

  const data = useRemote(
    async () => {
      if (!signedIn || !token) return null;
      const [preview, me] = await Promise.all([
        auth.withAuth((access) => api.practice.previewClaim(access, token)),
        auth.withAuth((access) => api.identity.getMe(access)).catch(() => null),
      ]);
      return { preview, me };
    },
    [api, auth.withAuth, signedIn, token],
  );

  if (!signedIn) return <SignedOutPrompt intro={t('claim.body')} />;
  if (!token) return <Screen><ErrorState error={new ApiError({ status: 404, code: 'not_found' })} /></Screen>;
  if (data.loading && !data.data) return <Screen><Loading /></Screen>;
  if (data.error || !data.data) {
    return <Screen><ErrorState error={data.error ?? new ApiError({ status: 404, code: 'not_found' })} onRetry={data.reload} /></Screen>;
  }

  const { preview, me } = data.data;
  const invited = preview.email.toLowerCase();
  const otherAccount = (me?.email ?? auth.session?.identifier ?? '').toLowerCase() !== invited;

  const accept = async () => {
    setBusy(true);
    setError(null);
    try {
      await auth.withAuth((access) => api.practice.acceptClaim(access, token));
      Alert.alert(t('practice.title'), t('claim.done'));
      router.dismissTo('/account');
    } catch (e) {
      const err = e instanceof ApiError ? e : new ApiError({ status: 0, code: 'unknown' });
      const needsVerification = err.code === 'forbidden' && err.fieldErrors.some((f) => f.code === 'email_unverified');
      setUnverified(needsVerification);
      setError(
        needsVerification
          ? 'claim.verifyEmail'
          : err.code === 'conflict'
            ? 'claim.conflict'
            : err.code === 'forbidden'
              ? 'claim.wrongEmail'
              : err.code === 'not_found'
                ? 'claim.invalid'
                : errorKey(err),
      );
    } finally {
      setBusy(false);
    }
  };

  const sendVerification = async () => {
    setBusy(true);
    try {
      const lang = language === 'ar' || language === 'fa' ? language : 'en';
      await auth.withAuth((access) => api.identity.requestEmailVerification(access, lang));
      setVerifySent(true);
    } catch (e) {
      setError(errorKey(e instanceof ApiError ? e : new ApiError({ status: 0, code: 'unknown' })));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen testID="claim-screen">
      <AppText variant="title">{t('claim.title', { name: preview.display_name })}</AppText>
      {preview.title ? <AppText muted>{preview.title}</AppText> : null}
      <Card>
        <AppText>{t('claim.body')}</AppText>
        <AppText variant="caption" muted selectable>
          {t('claim.for', { email: preview.email })}
        </AppText>
      </Card>
      {preview.status !== 'pending' ? (
        <AppText accessibilityRole="alert" style={{ color: theme.color.danger }} testID="claim-invalid">
          {t('claim.invalid')}
        </AppText>
      ) : otherAccount ? (
        <AppText accessibilityRole="alert" style={{ color: theme.color.danger }} testID="claim-other-account">
          {t('claim.otherAccount', { email: preview.email })}
        </AppText>
      ) : (
        <>
          {error ? (
            <AppText accessibilityRole="alert" style={{ color: theme.color.danger }} testID="claim-error">
              {t(error)}
            </AppText>
          ) : null}
          {verifySent ? (
            <AppText testID="claim-verify-sent">{t('claim.verifySent')}</AppText>
          ) : unverified ? (
            <Button label={t('claim.sendVerification')} icon="mail-outline" onPress={sendVerification} busy={busy} testID="claim-send-verification" />
          ) : null}
          <Button label={t('claim.accept')} icon="checkmark-circle-outline" onPress={accept} busy={busy} testID="claim-accept" />
        </>
      )}
    </Screen>
  );
}
