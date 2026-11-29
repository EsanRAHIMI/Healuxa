/**
 * Add a document (profile: uploadRecord). The file comes from the camera, the photo library (the
 * system picker, so no library permission is needed) or the document picker. PDF, JPEG or PNG up to
 * 10 MB, checked here before upload; profile-service checks the real type from the bytes again.
 */
import * as DocumentPicker from 'expo-document-picker';
import { randomUUID } from 'expo-crypto';
import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { Alert, Linking } from 'react-native';

import { ApiError } from '@/api/errors';
import {
  checkRecordFile,
  contentTypeOf,
  formatBytes,
  MAX_RECORD_BYTES,
  RECORD_TYPES,
  type RecordFile,
  type RecordType,
} from '@/api/recordsTypes';
import { useAuth } from '@/auth/AuthProvider';
import { haptics } from '@/haptics';
import { errorKey } from '@/hooks/useRemote';
import { type MessageKey, useI18n } from '@/i18n';
import { useApi } from '@/services';
import { useTheme } from '@/theme';
import { AppText, Button, Card, Chip, Row, Screen, TextField } from '@/ui/primitives';
import { SignedOutPrompt } from '@/ui/SignedOutPrompt';

const MB = Math.round(MAX_RECORD_BYTES / 1024 / 1024);
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export default function UploadRecord() {
  const { t, language } = useI18n();
  const theme = useTheme();
  const api = useApi();
  const auth = useAuth();
  const router = useRouter();
  const [file, setFile] = useState<RecordFile | null>(null);
  const [title, setTitle] = useState('');
  const [type, setType] = useState<RecordType>('lab_result');
  const [date, setDate] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const key = useRef(randomUUID());

  if (auth.status !== 'signedIn') return <SignedOutPrompt intro={t('records.lead')} />;

  const accept = (uri: string, name: string | null | undefined, mime: string | null | undefined, size: number | null | undefined) => {
    const ct = contentTypeOf(mime, name);
    const candidate = { uri, name: name || `document.${ct === 'application/pdf' ? 'pdf' : ct === 'image/png' ? 'png' : 'jpg'}`, type: ct ?? ('' as never), size: size ?? 0 };
    const check = ct ? checkRecordFile(candidate) : ({ ok: false, reason: 'type' } as const);
    if (!check.ok) {
      setFile(null);
      setError(check.reason === 'size' ? t('records.upload.tooLarge', { mb: MB }) : check.reason === 'empty' ? t('records.upload.empty') : t('records.upload.wrongType'));
      haptics.warning();
      return;
    }
    setError(null);
    setFile(candidate as RecordFile);
    if (!title) setTitle(candidate.name.replace(/\.[a-z0-9]+$/i, '').slice(0, 160));
    haptics.tap();
  };

  const settingsAlert = (message: string) =>
    Alert.alert(t('records.upload.title'), message, [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('common.openSettings'), onPress: () => Linking.openSettings() },
    ]);

  const fromCamera = async () => {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) return settingsAlert(t('records.upload.cameraDenied'));
    const res = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.8, exif: false });
    const a = res.canceled ? null : res.assets[0];
    if (a) accept(a.uri, a.fileName, a.mimeType ?? 'image/jpeg', a.fileSize);
  };
  const fromLibrary = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8, exif: false, selectionLimit: 1 });
    const a = res.canceled ? null : res.assets[0];
    if (a) accept(a.uri, a.fileName, a.mimeType, a.fileSize);
  };
  const fromFiles = async () => {
    const res = await DocumentPicker.getDocumentAsync({ type: ['application/pdf', 'image/jpeg', 'image/png'], copyToCacheDirectory: true, multiple: false });
    const a = res.canceled ? null : res.assets[0];
    if (a) accept(a.uri, a.name, a.mimeType, a.size);
  };

  const submit = async () => {
    if (!file) return setError(t('records.upload.chooseFile'));
    if (!title.trim()) return setError(t('records.upload.titleRequired'));
    if (date && !DATE.test(date)) return setError(t('records.upload.dateHint'));
    setBusy(true);
    setError(null);
    try {
      await auth.withAuth((tk) =>
        api.records.upload(tk, { file, title: title.trim(), type, document_date: date || undefined, note: note.trim() || undefined }, key.current)
      );
      haptics.success();
      router.back();
    } catch (e) {
      haptics.warning();
      if (e instanceof ApiError && e.status === 413) setError(t('records.upload.tooLarge', { mb: MB }));
      else if (e instanceof ApiError && e.status === 409) setError(t('records.upload.full'));
      else if (e instanceof ApiError && e.status === 422) setError(t('records.upload.wrongType'));
      else setError(e instanceof ApiError && !e.isNetwork ? t(errorKey(e)) : t('records.upload.failed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen testID="records-upload-screen" automaticallyAdjustKeyboardInsets>
      <AppText variant="label">{t('records.upload.file')}</AppText>
      <AppText variant="small" muted>
        {t('records.upload.fileHint', { mb: MB })}
      </AppText>
      <Row style={{ flexWrap: 'wrap' }}>
        <Button kind="secondary" icon="camera-outline" label={t('records.upload.camera')} onPress={fromCamera} testID="upload-camera" />
        <Button kind="secondary" icon="images-outline" label={t('records.upload.library')} onPress={fromLibrary} testID="upload-library" />
        <Button kind="secondary" icon="document-outline" label={t('records.upload.document')} onPress={fromFiles} testID="upload-file" />
      </Row>
      {file ? (
        <Card testID="upload-selected">
          <AppText>{t('records.upload.selected', { name: file.name, size: formatBytes(file.size, language) })}</AppText>
        </Card>
      ) : null}

      <TextField label={t('records.upload.docTitle')} value={title} onChangeText={setTitle} maxLength={160} testID="upload-title" />
      <AppText variant="label">{t('records.upload.type')}</AppText>
      <Row style={{ flexWrap: 'wrap', gap: theme.space(2) }}>
        {RECORD_TYPES.map((rt) => (
          <Chip key={rt} label={t(`records.types.${rt}` as MessageKey)} selected={type === rt} onPress={() => setType(rt)} testID={`upload-type-${rt}`} />
        ))}
      </Row>
      <TextField
        label={t('records.upload.date')}
        hint={t('records.upload.dateHint')}
        placeholder="YYYY-MM-DD"
        value={date}
        onChangeText={setDate}
        keyboardType="numbers-and-punctuation"
        maxLength={10}
        testID="upload-date"
      />
      <TextField label={t('records.upload.note')} value={note} onChangeText={setNote} maxLength={1000} multiline testID="upload-note" />
      {error ? (
        <AppText accessibilityRole="alert" style={{ color: theme.color.danger }} testID="upload-error">
          {error}
        </AppText>
      ) : null}
      <Button label={busy ? t('records.upload.uploading') : t('records.upload.submit')} onPress={submit} busy={busy} disabled={!file} testID="upload-submit" />
    </Screen>
  );
}
