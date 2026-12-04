/**
 * The line-printer text under the app's current name. The program's title line still carries the working name, and that
 * line is part of the hash behind every Run_ID, so the name is changed only where the plot is shown. No number changes.
 */
export function printedName(text: string): string {
  return text.replace('REALITY TWIN DELIVERY PIPELINE', 'GHOSTFLOW DELIVERY PIPELINE');
}
