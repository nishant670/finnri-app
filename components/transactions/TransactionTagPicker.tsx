import type { MaterialCommunityIcons } from '@expo/vector-icons';

import { PickerOptionList, PickerSheet } from '@/components/ui/PickerSheet';

/**
 * The tags an expense can carry. EMI, Refundable and Subscription each open
 * their own card; Savings (money set aside for a goal) offers a Goal.
 */
export const tagOptions = ['Savings', 'Investment', 'Lending', 'EMI', 'Refundable', 'Subscription', 'General'];

const TAG_ICONS: Record<string, keyof typeof MaterialCommunityIcons.glyphMap> = {
  Savings: 'piggy-bank-outline',
  Investment: 'chart-line',
  Lending: 'hand-coin-outline',
  EMI: 'calendar-sync-outline',
  Refundable: 'cash-refund',
  Subscription: 'autorenew',
  General: 'tag-outline',
};

export const tagIcon = (tag: string): keyof typeof MaterialCommunityIcons.glyphMap =>
  TAG_ICONS[tag] ?? 'tag-outline';

type TransactionTagPickerProps = {
  visible: boolean;
  selected: string;
  onClose: () => void;
  onSelect: (tag: string) => void;
  /** Leaves Savings out: a split expense is shared, never one person's savings. */
  hideSavings?: boolean;
};

/** The tag sheet opened from the Tag row under More details, drawn like R2-Payment. */
export function TransactionTagPicker({
  visible,
  selected,
  onClose,
  onSelect,
  hideSavings = false,
}: TransactionTagPickerProps) {
  return (
    <PickerSheet visible={visible} title="Tag" onClose={onClose}>
      <PickerOptionList
        accessibilityLabel="Tag"
        options={tagOptions
          .filter((tag) => !(hideSavings && tag === 'Savings'))
          .map((tag) => ({ key: tag, label: tag, icon: tagIcon(tag) }))}
        selectedKey={selected || 'General'}
        onSelect={onSelect}
      />
    </PickerSheet>
  );
}
