import type { TFunction } from 'i18next'

export const modelLabel = (t: TFunction, { displayName, longContext }: { displayName: string; longContext: boolean }) =>
  longContext ? t('admin:longContextModel', { model: displayName, interpolation: { escapeValue: false } }) : displayName
