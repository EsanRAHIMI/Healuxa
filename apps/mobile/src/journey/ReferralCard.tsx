import { View } from 'react-native';

import type { Referral } from '../api/types';
import { type MessageKey, useI18n } from '../i18n';
import { useTheme } from '../theme';
import { AppText, Button, Card, Row } from '../ui/primitives';
import { referralAction, referralCategoryLabel } from './plan';

export interface ReferralHandlers {
  onDecide: (referral: Referral, decision: 'accept' | 'decline') => void;
  onBook: (referral: Referral) => void;
  onAppointment: (appointmentId: string) => void;
}

/**
 * One referral: who referred, to whom, for what, both sides' answers and the next tap
 * (accept / decline, then book with the named practice).
 */
export function ReferralCard({ referral, handlers, busy }: { referral: Referral; handlers: ReferralHandlers; busy?: boolean }) {
  const { t } = useI18n();
  const theme = useTheme();
  const action = referralAction(referral);
  const name = referral.recipient.name ?? '';
  const category = referralCategoryLabel(referral.service_category, t);
  const status = t(`referral.status.${referral.status}` as MessageKey);
  return (
    <Card
      testID={`referral-${referral.id}`}
      style={[{ gap: theme.space(2) }, action === 'decide' ? { borderColor: theme.color.accent, borderWidth: 2 } : null]}
    >
      <AppText variant="caption" style={{ color: theme.color.accent, fontWeight: '600' }}>
        {category}
      </AppText>
      <AppText variant="heading">{t('referral.to', { name })}</AppText>
      <AppText variant="small" muted>
        {referral.referrer.type === 'concierge' ? t('referral.fromConcierge') : t('referral.from', { name: referral.referrer.name ?? '' })}
      </AppText>
      <View accessible accessibilityLabel={`${status}. ${t(`referral.recipient.${referral.recipient_status}` as MessageKey)}`}>
        <AppText variant="small" style={{ fontWeight: '600' }} testID={`referral-status-${referral.id}`}>
          {status}
        </AppText>
        <AppText variant="caption" muted>
          {t(`referral.recipient.${referral.recipient_status}` as MessageKey)}
        </AppText>
      </View>
      {referral.note ? <AppText variant="small">{t('referral.note', { note: referral.note })}</AppText> : null}

      {action === 'decide' ? (
        <Row style={{ gap: theme.space(2), flexWrap: 'wrap' }}>
          <Button label={t('referral.accept')} icon="checkmark" onPress={() => handlers.onDecide(referral, 'accept')} busy={busy} testID={`referral-accept-${referral.id}`} />
          <Button kind="secondary" label={t('referral.decline')} onPress={() => handlers.onDecide(referral, 'decline')} disabled={busy} testID={`referral-decline-${referral.id}`} />
        </Row>
      ) : null}
      {action === 'book' ? (
        <Button label={t('referral.book', { name })} icon="calendar-outline" onPress={() => handlers.onBook(referral)} testID={`referral-book-${referral.id}`} />
      ) : null}
      {action === 'locked' ? <AppText variant="small" muted>{t('referral.locked')}</AppText> : null}
      {action === 'appointment' && referral.appointment_id ? (
        <Button kind="secondary" label={t('referral.viewAppointment')} icon="calendar-outline" onPress={() => handlers.onAppointment(referral.appointment_id!)} testID={`referral-appointment-${referral.id}`} />
      ) : null}
    </Card>
  );
}
