import * as ImagePicker from 'expo-image-picker';
import { Redirect } from 'expo-router';
import { useState } from 'react';
import { Alert, Image, Linking, Switch, View } from 'react-native';

import { ApiError } from '@/api/errors';
import type { Account, Gender, SocialNetwork } from '@/api/types';
import { useAuth } from '@/auth/AuthProvider';
import { config } from '@/config';
import { errorKey, useRemote } from '@/hooks/useRemote';
import { useI18n } from '@/i18n';
import { useApi } from '@/services';
import { AppText, Button, Card, Chip, ErrorState, Loading, Screen, Section, TextField } from '@/ui/primitives';
import { useTheme } from '@/theme';

const PHONE_RE = /^\+?[0-9 ()-]{6,32}$/;
const USERNAME_RE = /^[a-z0-9](?:[a-z0-9_]|\.(?!\.))*[a-z0-9_]$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const LANGUAGES = [
  ['en', 'English'],
  ['ar', 'العربية'],
  ['fa', 'فارسی'],
  ['ru', 'Русский'],
  ['fr', 'Français'],
  ['de', 'Deutsch'],
  ['es', 'Español'],
  ['tr', 'Türkçe'],
  ['hi', 'हिन्दी'],
  ['ur', 'اردو'],
  ['zh', '中文'],
] as const;
const SOCIAL: { key: SocialNetwork; label: string }[] = [
  { key: 'instagram', label: 'Instagram' },
  { key: 'linkedin', label: 'LinkedIn' },
  { key: 'x', label: 'X' },
  { key: 'facebook', label: 'Facebook' },
  { key: 'youtube', label: 'YouTube' },
  { key: 'tiktok', label: 'TikTok' },
  { key: 'telegram', label: 'Telegram' },
];
const GENDERS: Gender[] = ['female', 'male', 'other', 'prefer_not_to_say'];
const AVATAR_MAX_BYTES = 2 * 1024 * 1024;

/**
 * My profile. Uses identity: authGetMe, authUpdateMe (details, public profile, private details),
 * authPutAvatar / authDeleteAvatar (photo). The sign-in e-mail is read-only.
 */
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
          <PhotoCard account={me.data} onChanged={me.reload} />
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
          {/* Each form remounts (key) when the saved values change, so it starts from them. */}
          <DetailsForm key={`d|${me.data.full_name}|${me.data.phone}`} account={me.data} onSaved={me.reload} />
          <PublicForm key={`p|${me.data.username}|${me.data.profile_visibility}|${me.data.bio}`} account={me.data} onSaved={me.reload} />
          <PrivateForm key={`x|${me.data.date_of_birth}|${me.data.gender}`} account={me.data} onSaved={me.reload} />
        </>
      ) : null}
    </Screen>
  );
}

function useSaver(onSaved: () => void) {
  const { t } = useI18n();
  const [saving, setSaving] = useState(false);
  const run = async (work: () => Promise<unknown>, onError?: (e: ApiError) => boolean) => {
    setSaving(true);
    try {
      await work();
      Alert.alert(t('profile.title'), t('profile.saved'));
      onSaved();
    } catch (e) {
      const err = e instanceof ApiError ? e : new ApiError({ status: 0, code: 'unknown' });
      if (!onError?.(err)) Alert.alert(t('profile.title'), t(errorKey(err)));
    } finally {
      setSaving(false);
    }
  };
  return { saving, run };
}

function initials(name: string): string {
  const parts = name.trim().split(/[\s.]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '')).toUpperCase() || '?';
}

function PhotoCard({ account, onChanged }: { account: Account; onChanged: () => void }) {
  const { t } = useI18n();
  const api = useApi();
  const auth = useAuth();
  const theme = useTheme();
  const [busy, setBusy] = useState(false);
  const uri = account.avatar_key ? api.identity.avatarUrl(account.avatar_key) : null;

  const pick = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return Alert.alert(t('profile.title'), t('profile.photoDenied'));
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.7, exif: false });
    const asset = res.canceled ? null : res.assets[0];
    if (!asset) return;
    if (asset.fileSize && asset.fileSize > AVATAR_MAX_BYTES) return Alert.alert(t('profile.title'), t('profile.photoTooLarge'));
    const type = asset.mimeType && /^image\/(jpeg|png|webp)$/.test(asset.mimeType) ? asset.mimeType : 'image/jpeg';
    setBusy(true);
    try {
      await auth.withAuth((token) => api.identity.uploadAvatar(token, { uri: asset.uri, type }));
      onChanged();
    } catch (e) {
      Alert.alert(t('profile.title'), e instanceof ApiError && e.status === 413 ? t('profile.photoTooLarge') : t('profile.photoFailed'));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    try {
      await auth.withAuth((token) => api.identity.removeAvatar(token));
      onChanged();
    } catch {
      Alert.alert(t('profile.title'), t('profile.photoFailed'));
    } finally {
      setBusy(false);
    }
  };

  const size = 96;
  return (
    <Card testID="profile-photo">
      <View style={{ alignItems: 'center', gap: theme.space(3) }}>
        {uri ? (
          <Image source={{ uri }} style={{ width: size, height: size, borderRadius: size / 2 }} accessibilityIgnoresInvertColors testID="profile-avatar" />
        ) : (
          <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: theme.color.nude, alignItems: 'center', justifyContent: 'center' }}>
            <AppText variant="title">{initials(account.full_name ?? account.username ?? '?')}</AppText>
          </View>
        )}
        {account.full_name ? <AppText variant="label">{account.full_name}</AppText> : null}
        {account.username ? (
          <AppText muted selectable>
            @{account.username}
          </AppText>
        ) : null}
        <Button kind="secondary" label={uri ? t('profile.photoChange') : t('profile.photoAdd')} onPress={pick} busy={busy} testID="profile-photo-pick" />
        {uri ? <Button kind="link" label={t('profile.photoRemove')} onPress={remove} disabled={busy} testID="profile-photo-remove" /> : null}
      </View>
    </Card>
  );
}

function DetailsForm({ account, onSaved }: { account: Account; onSaved: () => void }) {
  const { t } = useI18n();
  const api = useApi();
  const auth = useAuth();
  const [fullName, setFullName] = useState(account.full_name ?? '');
  const [phone, setPhone] = useState(account.phone ?? '');
  const [phoneError, setPhoneError] = useState<string | undefined>();
  const { saving, run } = useSaver(onSaved);

  const save = () => {
    const cleanPhone = phone.trim();
    if (cleanPhone && !PHONE_RE.test(cleanPhone)) return setPhoneError(t('profile.phoneInvalid'));
    setPhoneError(undefined);
    return run(() => auth.withAuth((token) => api.identity.updateMe(token, { full_name: fullName.trim(), phone: cleanPhone })));
  };

  return (
    <Card>
      <TextField label={t('profile.fullName')} value={fullName} onChangeText={setFullName} autoComplete="name" textContentType="name" maxLength={120} testID="profile-full-name" />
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

function PublicForm({ account, onSaved }: { account: Account; onSaved: () => void }) {
  const { t } = useI18n();
  const api = useApi();
  const auth = useAuth();
  const theme = useTheme();
  const [username, setUsername] = useState(account.username ?? '');
  const [isPublic, setIsPublic] = useState(account.profile_visibility === 'public');
  const [bio, setBio] = useState(account.bio ?? '');
  const [city, setCity] = useState(account.city ?? '');
  const [languages, setLanguages] = useState<string[]>(account.languages);
  const [website, setWebsite] = useState(account.website ?? '');
  const [social, setSocial] = useState<Partial<Record<SocialNetwork, string>>>(account.social_links);
  const [usernameError, setUsernameError] = useState<string | undefined>();
  const { saving, run } = useSaver(onSaved);

  const toggleLanguage = (code: string) => setLanguages((cur) => (cur.includes(code) ? cur.filter((c) => c !== code) : [...cur, code]));

  const save = () => {
    const name = username.trim().replace(/^@/, '').toLowerCase();
    if (name.length < 3 || name.length > 30 || !USERNAME_RE.test(name)) return setUsernameError(t('profile.usernameInvalid'));
    setUsernameError(undefined);
    const links = Object.fromEntries(Object.entries(social).filter(([, v]) => v && v.trim())) as Partial<Record<SocialNetwork, string>>;
    return run(
      () =>
        auth.withAuth((token) =>
          api.identity.updateMe(token, {
            username: name,
            profile_visibility: isPublic ? 'public' : 'private',
            bio: bio.trim(),
            city: city.trim(),
            languages,
            website: website.trim(),
            social_links: links,
          })
        ),
      (e) => {
        if (e.status === 409) {
          setUsernameError(t('profile.usernameTaken'));
          return true;
        }
        if (e.status === 422 && e.fieldErrors.some((f) => f.field.endsWith('username'))) {
          setUsernameError(t('profile.usernameReserved'));
          return true;
        }
        return false;
      }
    );
  };

  const pageUrl = account.username ? `https://${config.linkDomain}/@${account.username}` : null;

  return (
    <Section title={t('profile.publicTitle')} testID="profile-public">
      <Card>
        <AppText muted>{t('profile.publicLead')}</AppText>
        <TextField
          label={t('profile.username')}
          value={username}
          onChangeText={setUsername}
          hint={t('profile.usernameHint')}
          error={usernameError}
          autoCapitalize="none"
          autoCorrect={false}
          maxLength={31}
          testID="profile-username"
        />
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: theme.space(3) }}>
          <View style={{ flex: 1 }}>
            <AppText variant="label">{t('profile.makePublic')}</AppText>
            <AppText variant="caption" muted>
              {t('profile.makePublicHint')}
            </AppText>
          </View>
          <Switch value={isPublic} onValueChange={setIsPublic} accessibilityLabel={t('profile.makePublic')} testID="profile-public-switch" />
        </View>
        <TextField label={t('profile.bio')} value={bio} onChangeText={setBio} multiline maxLength={300} testID="profile-bio" />
        <TextField label={t('profile.city')} value={city} onChangeText={setCity} maxLength={80} textContentType="addressCity" testID="profile-city" />
        <AppText variant="label">{t('profile.languages')}</AppText>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.space(2) }}>
          {LANGUAGES.map(([code, label]) => (
            <Chip key={code} label={label} selected={languages.includes(code)} onPress={() => toggleLanguage(code)} testID={`profile-lang-${code}`} />
          ))}
        </View>
        <TextField
          label={t('profile.website')}
          value={website}
          onChangeText={setWebsite}
          keyboardType="url"
          autoCapitalize="none"
          autoCorrect={false}
          maxLength={200}
          placeholder="https://"
          testID="profile-website"
        />
        <AppText variant="label">{t('profile.social')}</AppText>
        <AppText variant="caption" muted>
          {t('profile.socialHint')}
        </AppText>
        {SOCIAL.map(({ key, label }) => (
          <TextField
            key={key}
            label={label}
            value={social[key] ?? ''}
            onChangeText={(v) => setSocial((cur) => ({ ...cur, [key]: v }))}
            autoCapitalize="none"
            autoCorrect={false}
            maxLength={200}
            placeholder="@"
            testID={`profile-social-${key}`}
          />
        ))}
        <Button label={t('profile.save')} onPress={save} busy={saving} testID="profile-public-save" />
        {pageUrl && account.profile_visibility === 'public' ? (
          <Button kind="link" label={t('profile.viewPage')} onPress={() => Linking.openURL(pageUrl)} testID="profile-view-page" />
        ) : null}
      </Card>
    </Section>
  );
}

function PrivateForm({ account, onSaved }: { account: Account; onSaved: () => void }) {
  const { t } = useI18n();
  const api = useApi();
  const auth = useAuth();
  const theme = useTheme();
  const [dob, setDob] = useState(account.date_of_birth ?? '');
  const [gender, setGender] = useState<Gender | null>(account.gender);
  const [dobError, setDobError] = useState<string | undefined>();
  const { saving, run } = useSaver(onSaved);

  const save = () => {
    const value = dob.trim();
    if (value && (!DATE_RE.test(value) || Number.isNaN(Date.parse(value)) || value > new Date().toISOString().slice(0, 10)))
      return setDobError(t('profile.dobInvalid'));
    setDobError(undefined);
    return run(() => auth.withAuth((token) => api.identity.updateMe(token, { date_of_birth: value || null, gender })));
  };

  return (
    <Section title={t('profile.privateTitle')} testID="profile-private">
      <Card>
        <AppText muted>{t('profile.privateLead')}</AppText>
        <TextField
          label={t('profile.dateOfBirth')}
          value={dob}
          onChangeText={setDob}
          hint={t('profile.dateOfBirthHint')}
          error={dobError}
          keyboardType="numbers-and-punctuation"
          maxLength={10}
          placeholder="1990-05-04"
          textContentType="birthdate"
          testID="profile-dob"
        />
        <AppText variant="label">{t('profile.gender')}</AppText>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.space(2) }}>
          {GENDERS.map((g) => (
            <Chip key={g} label={t(`profile.gender_${g}`)} selected={gender === g} onPress={() => setGender(gender === g ? null : g)} testID={`profile-gender-${g}`} />
          ))}
        </View>
        <Button label={t('profile.save')} onPress={save} busy={saving} testID="profile-private-save" />
      </Card>
    </Section>
  );
}
