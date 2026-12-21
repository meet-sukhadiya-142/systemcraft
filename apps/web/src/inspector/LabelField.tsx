import {
  codePointLength,
  isValidLabel,
  LABEL_MAX_CODE_POINTS,
  sanitiseLabel,
} from '@systemcraft/domain';
import { TextField } from './fields';

/**
 * Labels pass through sanitiseLabel() before entering the doc (CONTRACTS §3.1). A label the schema would reject
 * (blank, or over 60 code points) would make the document malformed, so it is not stored: the field keeps it with
 * the error instead.
 */
export function labelError(raw: string): string | null {
  const label = sanitiseLabel(raw);
  if (isValidLabel(label)) {
    return null;
  }
  return codePointLength(label) > LABEL_MAX_CODE_POINTS
    ? `E_TEXT_LIMIT · labels are at most ${LABEL_MAX_CODE_POINTS} characters`
    : 'E_VALIDATION · a label needs at least one visible character';
}

export function LabelField({
  value,
  disabled,
  onCommit,
}: {
  value: string;
  disabled: boolean;
  onCommit: (label: string) => void;
}) {
  return (
    <TextField
      label="Label"
      value={value}
      disabled={disabled}
      onCommit={(raw) => {
        const error = labelError(raw);
        if (error === null) {
          onCommit(sanitiseLabel(raw));
        }
        return error;
      }}
    />
  );
}
