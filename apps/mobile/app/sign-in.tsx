import { useRouter } from 'expo-router';
import { Linking } from 'react-native';

import { useAuth } from '@/auth/AuthProvider';
import { config } from '@/config';
import { useI18n } from '@/i18n';
import { usePrefs } from '@/prefs';
import { CredentialsForm } from '@/ui/CredentialsForm';

/** Sign in. Uses identity: authLogin. */
export default function SignIn() {
  const auth = useAuth();
  const router = useRouter();
  const { update } = usePrefs();
  const { language } = useI18n();
  // Password reset lives on the web, like the e-mailed link.
  return (
    <CredentialsForm
      mode="signIn"
      onSubmit={async (identifier, password) => {
        await auth.signIn(identifier, password);
        await update({ welcomeSeen: true });
        router.dismissTo('/account');
      }}
      onSwitch={() => router.replace('/register')}
      onForgot={() => Linking.openURL(`https://${config.linkDomain}/${language}/forgot-password`)}
    />
  );
}
