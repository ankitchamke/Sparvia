export type ClassValue = string | false | null | undefined;

/**
 * Joins conditional class names without introducing external runtime dependencies.
 */
export function cn(...inputs: ClassValue[]): string {
  return inputs.filter(Boolean).join(" ");
}
