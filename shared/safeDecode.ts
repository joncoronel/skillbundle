/** The plain text of a percent-encoded piece of a URL. As it is when it can't be decoded,
 *  which a "%" of its own does. */
export function safeDecode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}
