/**
 * "alice@example.com" -> "a***@example.com". Tells the user WHICH mailbox got a code without
 * handing the full address to whoever can see the screen. The domain stays visible (it is what
 * people recognise: gmail.com vs the work address); the local part keeps its first character.
 * An address without a usable "@" yields "***".
 */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  if (at < 1 || at === email.length - 1) return '***';
  const first = Array.from(email.slice(0, at))[0] ?? '';
  return `${first}***${email.slice(at)}`;
}
