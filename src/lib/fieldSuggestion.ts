/** Check whether a suggested replacement is valid at the recorded position. */
export function canApplySuggestion(
  currentText: string,
  start: number,
  expectedConverted: string
): boolean {
  if (start < 0 || start + expectedConverted.length > currentText.length) {
    return false;
  }
  return currentText.slice(start, start + expectedConverted.length) === expectedConverted;
}

/** Replace the converted word at the recorded start position and compute the restored caret. */
export function applySuggestion(
  currentText: string,
  start: number,
  expectedConverted: string,
  suggestedNative: string,
  recordedCaret: number
): { newText: string; newCaret: number } | null {
  if (!canApplySuggestion(currentText, start, expectedConverted)) {
    return null;
  }
  const newText =
    currentText.slice(0, start) +
    suggestedNative +
    currentText.slice(start + expectedConverted.length);
  const diff = suggestedNative.length - expectedConverted.length;
  const newCaret = recordedCaret + diff;
  return { newText, newCaret };
}
