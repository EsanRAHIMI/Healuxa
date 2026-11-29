import { brand, colors } from '@healuxa/design-tokens';

import { darkTheme, lightTheme } from '../theme';

describe('theme', () => {
  it('reads every colour from @healuxa/design-tokens', () => {
    expect(lightTheme.color.background).toBe(brand.creamIvory);
    expect(lightTheme.color.text).toBe(brand.deepBotanical);
    expect(lightTheme.color.nude).toBe(brand.softNude);
    expect(lightTheme.color.ai).toBe(brand.electricEmerald);
    expect(lightTheme.color.special).toBe(brand.neonLime);
    expect(darkTheme.color.background).toBe(brand.deepBotanical);
    expect(darkTheme.color.surface).toBe(colors.dark.surface);
  });

  it('puts Deep Botanical labels on emerald, lime and nude fills', () => {
    for (const t of [lightTheme, darkTheme]) {
      expect(t.color.onAi).toBe(brand.deepBotanical);
      expect(t.color.onSpecial).toBe(brand.deepBotanical);
      expect(t.color.onSecondary).toBe(brand.deepBotanical);
    }
  });
});
