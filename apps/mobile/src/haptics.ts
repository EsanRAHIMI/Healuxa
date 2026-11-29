/** Light haptic feedback for confirmations. Never throws (no haptics engine on some devices). */
import * as Haptics from 'expo-haptics';

export const haptics = {
  tap: () => void Haptics.selectionAsync().catch(() => undefined),
  success: () => void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined),
  warning: () => void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => undefined),
};
